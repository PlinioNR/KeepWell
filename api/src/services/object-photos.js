import { lockHouseActor } from './house-access.js';
import { getDatabase, withDatabaseTransaction } from '../database.js';
import { parseObjectId, toPublicObject } from '../models/object.js';
import { normalizePhoto, writePhotoFile, readPhotoFile, removePhotoFile } from '../storage/photo-files.js';
import { httpError } from '../validation.js';

const notFound = () => httpError(404, 'Objeto não encontrado.');

// Middleware: confirma que o objeto existe antes de receber o ficheiro (evita ler uploads inúteis).
export async function requirePhotoUploadAccess(req, res, next) {
  const object = await getDatabase().collection('objects').findOne(
    { _id: parseObjectId(req.params.id), houseId: req.auth.user.houseId }, { projection: { _id: 1 } }
  );
  if (!object) return res.status(404).json({ error: 'Objeto não encontrado.' });
  next();
}

// Grava a nova foto no disco, liga-a ao objeto e só depois apaga a foto anterior.
export async function saveObjectPhoto(id, buffer, actor) {
  const _id = parseObjectId(id);
  const key = await writePhotoFile(await normalizePhoto(buffer));
  const updatedAt = new Date();
  let previous;
  try {
    previous = await withDatabaseTransaction(async (database, session) => {
      await lockHouseActor(database, session, actor);
      const found = await database.collection('objects').findOneAndUpdate(
        { _id, houseId: actor.houseId }, { $set: { photoKey: key, updatedAt } }, { session }
      );
      if (!found) throw notFound();
      return found;
    });
  } catch (error) {
    // A gravação falhou: apaga o ficheiro novo, mas só se nenhum objeto o estiver a usar
    // (a BD pode ter gravado e só a resposta se ter perdido).
    try {
      const linked = await getDatabase().collection('objects').findOne({ photoKey: key }, { projection: { _id: 1 } });
      if (!linked) await removePhotoFile(key);
    } catch { console.error('Limpeza de fotografia pendente após falha de ligação.'); }
    throw error;
  }
  await removePhotoFile(previous.photoKey);
  return toPublicObject({ ...previous, photoKey: key, updatedAt });
}

export async function getObjectPhoto(id, actor) {
  const object = await getDatabase().collection('objects').findOne({ _id: parseObjectId(id), houseId: actor.houseId });
  if (!object) throw notFound();
  if (!object.photoKey) throw httpError(404, 'Fotografia não encontrada.');
  return readPhotoFile(object.photoKey);
}

export async function deleteObjectPhoto(id, actor) {
  const object = await withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor);
    return database.collection('objects').findOneAndUpdate(
      { _id: parseObjectId(id), houseId: actor.houseId }, { $set: { photoKey: null, updatedAt: new Date() } }, { session }
    );
  });
  if (!object) throw notFound();
  await removePhotoFile(object.photoKey);
}
