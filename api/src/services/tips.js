import { lockHouseActor } from './house-access.js';
import { getDatabase, withDatabaseTransaction } from '../database.js';
import { toPublicTip } from '../models/tip.js';
import { parseObjectId } from '../models/object.js';
import { checkFields, cleanLine, cleanText, httpError, parseId, parsePagination, parseSearch } from '../validation.js';

const managers = ['owner', 'manager'];
const notFound = () => httpError(404, 'Dica não encontrada.');
const objectNotFound = () => httpError(404, 'Objeto não encontrado.');
// Dicas antigas (por categoria) não têm objectId: este filtro deixa-as de fora.
const hasObject = { objectId: { $type: 'objectId' } };

const parseTipId = id => parseId(id, 'Identificador de dica inválido.');

// Link opcional para um vídeo: vazio = sem vídeo. Só aceita http/https e sem utilizador/palavra-passe no link.
function parseVideoUrl(value) {
  const url = typeof value === 'string' ? value.trim() : value;
  if (url === undefined || url === null || url === '') return null;
  if (typeof url === 'string' && url.length <= 2048 && /^https?:\/\/\S+$/i.test(url) && URL.canParse(url)) {
    const parsed = new URL(url);
    if (parsed.hostname && !parsed.username && !parsed.password) return parsed.href;
  }
  throw httpError(400, 'O vídeo deve ter um link HTTP ou HTTPS válido, até 2048 caracteres.');
}

// Valida os campos da dica. partial = true (editar) valida só os campos enviados.
function tipFields(body, partial = false) {
  checkFields(body, ['title', 'text', 'objectId', 'videoUrl'], 'Envia title, text, objectId e/ou videoUrl.', true);
  const has = key => !partial || Object.hasOwn(body, key);
  const changes = {};
  if (has('title')) changes.title = cleanLine(body.title, 2, 120, 'O campo title deve ter entre 2 e 120 caracteres.');
  if (has('text')) changes.text = cleanText(body.text, 3000, 'O campo text deve ter entre 1 e 3000 caracteres.', 1);
  if (has('objectId')) changes.objectId = parseObjectId(body.objectId);
  if (has('videoUrl')) changes.videoUrl = parseVideoUrl(body.videoUrl);
  return changes;
}

// Confirma que o objeto é da casa, escrevendo nele (tal como deleteObject) para não ficarem dicas órfãs.
async function lockObject(database, session, objectId, houseId) {
  const result = await database.collection('objects').updateOne(
    { _id: objectId, houseId }, { $inc: { referenceVersion: 1 } }, { session }
  );
  if (!result.matchedCount) throw objectNotFound();
}

// Todas as funções recebem a pessoa autenticada (actor) e só veem as dicas da casa dela.
export async function listTips(query, actor) {
  const { page, pageSize } = parsePagination(query, ['objectId', 'search']);
  const filter = { houseId: actor.houseId, ...hasObject };
  if (query.objectId !== undefined) {
    filter.objectId = parseObjectId(query.objectId);
    const object = await getDatabase().collection('objects').findOne(
      { _id: filter.objectId, houseId: actor.houseId }, { projection: { _id: 1 } }
    );
    if (!object) throw objectNotFound();
  }
  const title = parseSearch(query.search, 60);
  if (title) filter.title = title;
  const collection = getDatabase().collection('tips');
  const [tips, total] = await Promise.all([
    collection.find(filter).sort({ title: 1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize).toArray(),
    collection.countDocuments(filter)
  ]);
  return { tips: tips.map(toPublicTip), page, pageSize, total };
}

export async function getTip(id, actor) {
  const tip = await getDatabase().collection('tips').findOne({ _id: parseTipId(id), houseId: actor.houseId, ...hasObject });
  if (!tip) throw notFound();
  return toPublicTip(tip);
}

export async function createTip(body, actor) {
  const fields = tipFields(body);
  return withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor, managers);
    await lockObject(database, session, fields.objectId, actor.houseId);
    const now = new Date();
    const tip = { ...fields, houseId: actor.houseId, createdAt: now, updatedAt: now };
    const { insertedId } = await database.collection('tips').insertOne(tip, { session });
    return toPublicTip({ ...tip, _id: insertedId });
  });
}

export async function updateTip(id, body, actor) {
  const _id = parseTipId(id);
  const changes = tipFields(body, true);
  return withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor, managers);
    const filter = { _id, houseId: actor.houseId, ...hasObject };
    const current = await database.collection('tips').findOne(filter, { session });
    if (!current) throw notFound();
    await lockObject(database, session, changes.objectId ?? current.objectId, actor.houseId);
    const tip = await database.collection('tips').findOneAndUpdate(
      filter, { $set: { ...changes, updatedAt: new Date() } }, { session, returnDocument: 'after' }
    );
    return toPublicTip(tip);
  });
}

export async function deleteTip(id, actor) {
  return withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor, managers);
    const result = await database.collection('tips').deleteOne(
      { _id: parseTipId(id), houseId: actor.houseId, ...hasObject }, { session }
    );
    if (!result.deletedCount) throw notFound();
  });
}
