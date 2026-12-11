import { lockHouseActor } from './house-access.js';
import { lisbonDate } from './tasks.js';
import { removePhotoFile } from '../storage/photo-files.js';
import { getDatabase, withDatabaseTransaction } from '../database.js';
import { buildObject, parseObjectId, toPublicObject } from '../models/object.js';
import { checkFields, httpError, parseId, parsePagination, parseSearch } from '../validation.js';

// Todas as funções recebem a pessoa autenticada (actor) e só veem os objetos da casa dela.
const notFound = () => httpError(404, 'Objeto não encontrado.');

// Confirma que a categoria existe, escrevendo nela (referenceVersion é só um contador técnico).
// deleteCategory escreve na mesma categoria: as duas transações não podem passar ao mesmo tempo,
// por isso nunca fica um objeto ligado a uma categoria apagada.
async function lockCategory(database, session, categoryId) {
  const category = await database.collection('categories').findOneAndUpdate(
    { _id: categoryId }, { $inc: { referenceVersion: 1 } }, { session, projection: { _id: 1 } }
  );
  if (!category) throw httpError(400, 'A categoria selecionada não existe.');
}

export async function createObject(body, actor) {
  const object = buildObject(body, actor.houseId);
  return withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor);
    await lockCategory(database, session, object.categoryId);
    const result = await database.collection('objects').insertOne(object, { session });
    return toPublicObject({ ...object, _id: result.insertedId });
  });
}

// Constrói o filtro a partir de valores simples; não copia operadores enviados pelo cliente.
export function parseObjectFilters(query = {}) {
  const filter = {};
  const name = parseSearch(query.search, 100);
  if (name) filter.name = name;
  // categoryId vazio significa "Todas as categorias".
  const categoryId = typeof query.categoryId === 'string' ? query.categoryId.trim() : query.categoryId;
  if (categoryId) filter.categoryId = parseId(categoryId, 'Seleciona uma categoria válida.');
  return filter;
}

// Junta a cada objeto o próximo cuidado por fazer (de hoje em diante), com uma só consulta para a página toda.
async function objectsWithNextCare(objects, houseId) {
  if (!objects.length) return [];
  const next = await getDatabase().collection('tasks').aggregate([
    { $match: {
      houseId, status: 'pending', dueOn: { $gte: lisbonDate(new Date()) },
      objectId: { $in: objects.map(object => object._id) }
    } },
    { $sort: { dueOn: 1, _id: 1 } },
    { $group: { _id: '$objectId', task: { $first: { id: { $toString: '$_id' }, title: '$title', dueOn: '$dueOn' } } } }
  ]).toArray();
  const byObject = new Map(next.map(({ _id, task }) => [_id.toString(), task]));
  return objects.map(object => ({
    ...toPublicObject(object), nextCare: byObject.get(object._id.toString()) ?? null
  }));
}

export async function listObjects(actor, query = {}) {
  const { page, pageSize } = parsePagination(query, ['search', 'categoryId']);
  const collection = getDatabase().collection('objects');
  const filter = { houseId: actor.houseId, ...parseObjectFilters(query) };
  const [objects, total] = await Promise.all([
    collection.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).toArray(),
    collection.countDocuments(filter)
  ]);
  return { objects: await objectsWithNextCare(objects, actor.houseId), page, pageSize, total };
}

export async function getObject(id, actor) {
  const object = await getDatabase().collection('objects').findOne({ _id: parseObjectId(id), houseId: actor.houseId });
  if (!object) throw notFound();
  const [result] = await objectsWithNextCare([object], actor.houseId);
  return result;
}

export async function updateObject(id, body, actor) {
  const _id = parseObjectId(id);
  const filter = { _id, houseId: actor.houseId };
  checkFields(body, ['name', 'categoryId', 'acquiredOn', 'description'],
    'Envia name, categoryId, acquiredOn e/ou description.', true);
  return withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor);
    const objects = database.collection('objects');
    const current = await objects.findOne(filter, { session });
    if (!current) throw notFound();
    // Junta os campos enviados aos atuais e valida o resultado com as regras da criação.
    const validated = buildObject({
      name: current.name, categoryId: current.categoryId.toString(),
      acquiredOn: current.acquiredOn, description: current.description, ...body
    }, actor.houseId);
    if (!validated.categoryId.equals(current.categoryId)) {
      await lockCategory(database, session, validated.categoryId);
    }
    const { name, description, categoryId, acquiredOn, updatedAt } = validated;
    const updated = await objects.findOneAndUpdate(
      filter, { $set: { name, description, categoryId, acquiredOn, updatedAt } }, { session, returnDocument: 'after' }
    );
    if (!updated) throw notFound();
    return toPublicObject(updated);
  });
}

// Só se elimina um objeto sem cuidados. As dicas do objeto são apagadas na mesma transação.
export async function deleteObject(id, actor) {
  const filter = { _id: parseObjectId(id), houseId: actor.houseId };
  const photoKey = await withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor);
    // Escreve no objeto, tal como a criação de cuidados e dicas, para não ficarem órfãos.
    const object = await database.collection('objects').findOneAndUpdate(
      filter, { $inc: { referenceVersion: 1 } }, { session, projection: { photoKey: 1 } }
    );
    if (!object) throw notFound();
    const task = await database.collection('tasks').findOne({ objectId: filter._id }, { session, projection: { _id: 1 } });
    if (task) throw httpError(409, 'O objeto tem tarefas associadas e não pode ser eliminado.');
    await database.collection('tips').deleteMany({ objectId: filter._id, houseId: actor.houseId }, { session });
    await database.collection('objects').deleteOne(filter, { session });
    return object.photoKey;
  });
  // Só apaga a imagem do disco depois de a eliminação ficar confirmada na BD.
  await removePhotoFile(photoKey);
}
