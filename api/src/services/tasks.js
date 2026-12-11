import { scopeFor, lockHouseActor } from './house-access.js';
import { parseObjectId } from '../models/object.js';
import { getDatabase, withDatabaseTransaction } from '../database.js';
import { buildTask, parseTaskId, toPublicTask, validateTaskDate } from '../models/task.js';
import { checkFields, cleanText, httpError, parsePagination } from '../validation.js';

const managers = ['owner', 'manager'];
const notFound = () => httpError(404, 'Cuidado não encontrado.');

// Data de hoje em Portugal, no formato AAAA-MM-DD (o formato sueco "sv-SE" é igual).
export function lisbonDate(now) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(now);
}

// Cria o cuidado com o dono certo: a casa da pessoa (ou a própria pessoa nas contas antigas).
function taskFor(body, actor) {
  const task = buildTask(body, actor._id ?? actor);
  if (actor.houseId) { task.houseId = actor.houseId; delete task.userId; }
  return task;
}

export async function createTask(body, actor) {
  const task = taskFor(body, actor);
  return withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor, managers);
    // Escreve no objeto, tal como deleteObject, para não ficarem cuidados órfãos.
    const object = await database.collection('objects').findOneAndUpdate(
      { _id: task.objectId, ...scopeFor(actor) }, { $inc: { referenceVersion: 1 } }, { session, projection: { _id: 1 } }
    );
    // A mesma mensagem para um objeto inexistente ou de outra casa.
    if (!object) throw httpError(404, 'Objeto não encontrado.');
    const result = await database.collection('tasks').insertOne(task, { session });
    return toPublicTask({ ...task, _id: result.insertedId });
  });
}

// Filtro da lista de cuidados.
// status: pending = por fazer a partir de hoje; overdue = por fazer com data já passada; completed = feitos.
export function buildTaskFilter(actor, { objectId, status, dueFrom, dueTo }, now = new Date()) {
  const filter = actor?.houseId ? { houseId: actor.houseId } : { userId: actor };
  if (objectId !== undefined) filter.objectId = parseObjectId(objectId);
  const range = {};
  if (dueFrom !== undefined) range.$gte = validateTaskDate(dueFrom);
  if (dueTo !== undefined) range.$lte = validateTaskDate(dueTo);
  if (dueFrom > dueTo) throw httpError(400, 'A data inicial deve ser anterior ou igual à data final.');
  if (Object.keys(range).length) filter.dueOn = range;
  if (status === undefined) return filter;
  if (!['pending', 'overdue', 'completed'].includes(status)) throw httpError(400, 'Usa pending, overdue ou completed.');
  if (status === 'completed') return { ...filter, status };

  const today = lisbonDate(now);
  filter.status = 'pending';
  if (status === 'overdue') range.$lt = today;
  else if (dueFrom === undefined || dueFrom < today) range.$gte = today;
  filter.dueOn = range;
  return filter;
}

// Junta o nome do objeto a cada cuidado, com uma só consulta para a página toda.
async function tasksWithObjectName(tasks, scope) {
  if (!tasks.length) return [];
  const objects = await getDatabase().collection('objects').find(
    { ...scope, _id: { $in: tasks.map(task => task.objectId) } }, { projection: { name: 1 } }
  ).toArray();
  const names = new Map(objects.map(object => [object._id.toString(), object.name]));
  return tasks.map(task => ({ ...toPublicTask(task), objectName: names.get(task.objectId.toString()) ?? null }));
}

async function readTaskPage(filter, { page, pageSize }, actor) {
  const collection = getDatabase().collection('tasks');
  const [tasks, total] = await Promise.all([
    collection.find(filter).sort({ dueOn: 1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize).toArray(),
    collection.countDocuments(filter)
  ]);
  return { tasks: await tasksWithObjectName(tasks, scopeFor(actor)), page, pageSize, total };
}

export async function listTasks(actor, query = {}) {
  const page = parsePagination(query, ['objectId', 'status', 'dueFrom', 'dueTo']);
  return readTaskPage(buildTaskFilter(actor, query), page, actor);
}

// Cuidados por fazer com lembrete ligado (vazio se a pessoa desligou os lembretes).
export async function listReminders(user, query) {
  const page = parsePagination(query);
  if (user.preferences?.remindersEnabled !== true) return { tasks: [], ...page, total: 0 };
  return readTaskPage({ ...buildTaskFilter(user, { status: 'pending' }), reminderEnabled: true }, page, user);
}

export async function getTask(id, actor) {
  const task = await getDatabase().collection('tasks').findOne({ _id: parseTaskId(id), ...scopeFor(actor) });
  if (!task) throw notFound();
  const [result] = await tasksWithObjectName([task], scopeFor(actor));
  return result;
}

// A conclusão só aceita notas; o estado e a data de realização são definidos pelo servidor.
export function validateCompletion(body = {}) {
  checkFields(body, ['notes'], 'Envia apenas notes, ou um objeto JSON vazio.');
  return cleanText(body.notes, 1000, 'As observações devem ser texto com até 1000 caracteres.');
}

export async function completeTask(id, body, actor) {
  const _id = parseTaskId(id);
  const notes = validateCompletion(body);
  const now = new Date();

  return withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor, managers);
    const collection = database.collection('tasks');
    const completed = await collection.findOneAndUpdate(
      { _id, ...scopeFor(actor), status: 'pending' },
      { $set: { status: 'completed', completedAt: now, notes, updatedAt: now } },
      { session, returnDocument: 'after' }
    );
    // Já estava concluído: devolve-o como está (concluir duas vezes não cria repetições).
    if (!completed) {
      const current = await collection.findOne({ _id, ...scopeFor(actor) }, { session });
      if (!current) throw notFound();
      return toPublicTask(current);
    }
    if (completed.repeatEveryDays) {
      // Próximo cuidado = hoje (em Lisboa) + N dias. Contas em UTC para a mudança de hora não interferir.
      const nextDate = new Date(lisbonDate(now) + 'T00:00:00.000Z');
      nextDate.setUTCDate(nextDate.getUTCDate() + completed.repeatEveryDays);
      const { title, description, repeatEveryDays, reminderEnabled } = completed;
      const next = taskFor({
        objectId: completed.objectId.toString(), title, description, repeatEveryDays, reminderEnabled,
        dueOn: nextDate.toISOString().slice(0, 10)
      }, actor);
      // Fica gravado na mesma transação que a conclusão.
      await collection.insertOne(next, { session });
    }
    return toPublicTask(completed);
  });
}

// Histórico do objeto: cuidados concluídos (mais recentes primeiro) e, na última página, a data em que foi adicionado.
export async function listObjectHistory(id, scope, query) {
  const { page, pageSize } = parsePagination(query);
  const objectId = parseObjectId(id);
  const database = getDatabase();
  const object = await database.collection('objects').findOne({ _id: objectId, ...scope }, { projection: { name: 1, createdAt: 1 } });
  if (!object) throw httpError(404, 'Objeto não encontrado.');
  const collection = database.collection('tasks');
  const filter = { ...scope, objectId, status: 'completed' };
  const [tasks, total] = await Promise.all([
    collection.find(filter).sort({ completedAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).toArray(),
    collection.countDocuments(filter)
  ]);
  const completedTasks = tasks.map(task => ({ ...toPublicTask(task), objectName: object.name }));
  const events = completedTasks.map(task => ({ type: 'care_completed', occurredAt: task.completedAt, task }));
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  if (page === lastPage && object.createdAt) events.push({ type: 'object_added', occurredAt: object.createdAt });
  return { tasks: completedTasks, events, page, pageSize, total };
}

// Só se editam ou apagam cuidados por fazer. Distingue "não existe" (404) de "já concluído" (409).
async function rejectPendingChange(collection, filter, session) {
  const existing = await collection.findOne(filter, { session, projection: { _id: 1 } });
  if (!existing) throw notFound();
  throw httpError(409, 'O cuidado já foi concluído.');
}

export async function updateTask(id, body, actor) {
  checkFields(body, ['title', 'description', 'dueOn', 'repeatEveryDays', 'reminderEnabled'],
    'Envia title, description, dueOn, repeatEveryDays e/ou reminderEnabled.', true);
  return withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor, managers);
    const filter = { _id: parseTaskId(id), ...scopeFor(actor) };
    const collection = database.collection('tasks');
    const current = await collection.findOne({ ...filter, status: 'pending' }, { session });
    if (!current) return rejectPendingChange(collection, filter, session);
    // Valida com as regras da criação (título e data atuais preenchem o que não foi enviado).
    const validated = buildTask({
      objectId: current.objectId.toString(), title: current.title, dueOn: current.dueOn, ...body
    }, actor._id ?? actor);
    // Grava só os campos enviados, para não apagar alterações feitas ao mesmo tempo noutros campos.
    const changes = { updatedAt: validated.updatedAt };
    for (const key of Object.keys(body)) changes[key] = validated[key];
    const updated = await collection.findOneAndUpdate(
      { ...filter, status: 'pending' }, { $set: changes }, { session, returnDocument: 'after' }
    );
    if (!updated) return rejectPendingChange(collection, filter, session);
    return toPublicTask(updated);
  });
}

export async function deleteTask(id, actor) {
  const filter = { _id: parseTaskId(id), ...scopeFor(actor) };
  return withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor, managers);
    const collection = database.collection('tasks');
    const result = await collection.deleteOne({ ...filter, status: 'pending' }, { session });
    if (!result.deletedCount) await rejectPendingChange(collection, filter, session);
  });
}
