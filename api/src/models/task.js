import { setupCollection } from '../database.js';
import { checkFields, cleanLine, cleanText, httpError, parseDate, parseId } from '../validation.js';

export const parseTaskId = id => parseId(id, 'Identificador de cuidado inválido.');
export const validateTaskDate = value => parseDate(value, 'A data prevista deve ser uma data válida AAAA-MM-DD.');

// Valida o pedido e devolve o cuidado a guardar.
// O estado e as datas internas são definidos pelo servidor, nunca pelo cliente.
// A casa vem da sessão, nunca do pedido.
export function buildTask(body, houseId) {
  checkFields(body, ['objectId', 'title', 'description', 'dueOn', 'repeatEveryDays', 'reminderEnabled'],
    'Envia apenas objectId, title, description, dueOn, repeatEveryDays e reminderEnabled.');
  const { reminderEnabled = false, repeatEveryDays = null } = body;
  if (typeof reminderEnabled !== 'boolean') throw httpError(400, 'reminderEnabled deve ser true ou false.');
  // null = não repete; senão, número de dias até ao próximo cuidado.
  if (repeatEveryDays !== null && !(Number.isInteger(repeatEveryDays) && repeatEveryDays >= 1 && repeatEveryDays <= 365)) {
    throw httpError(400, 'A repetição deve ser null ou um número inteiro de 1 a 365 dias.');
  }
  const now = new Date();
  return {
    objectId: parseId(body.objectId, 'Seleciona um objeto válido.'),
    houseId,
    title: cleanLine(body.title, 2, 120, 'O título deve ter entre 2 e 120 caracteres.'),
    description: cleanText(body.description, 1000, 'A descrição do cuidado deve ser texto com até 1000 caracteres.'),
    dueOn: validateTaskDate(body.dueOn),
    repeatEveryDays, reminderEnabled,
    status: 'pending', completedAt: null, notes: '', createdAt: now, updatedAt: now
  };
}

// Lista explícita dos campos que saem na resposta da API.
export function toPublicTask(task) {
  return {
    id: task._id.toString(), objectId: task.objectId.toString(), title: task.title,
    description: task.description ?? '', reminderEnabled: task.reminderEnabled ?? false,
    dueOn: task.dueOn, repeatEveryDays: task.repeatEveryDays ?? null, status: task.status,
    completedAt: task.completedAt, notes: task.notes ?? '', createdAt: task.createdAt, updatedAt: task.updatedAt
  };
}

// Regras da coleção no MongoDB (aplicadas pelo "npm run db:setup").
// userId só existe em cuidados antigos, anteriores às casas.
export async function setupTasks(database) {
  const tasks = await setupCollection(database, 'tasks', {
    bsonType: 'object', additionalProperties: false,
    anyOf: [{ required: ['userId'] }, { required: ['houseId'] }],
    required: ['objectId', 'title', 'dueOn', 'status', 'completedAt', 'createdAt', 'updatedAt'],
    properties: {
      _id: { bsonType: 'objectId' }, objectId: { bsonType: 'objectId' },
      userId: { bsonType: 'objectId' }, houseId: { bsonType: 'objectId' },
      title: { bsonType: 'string', minLength: 2, maxLength: 120, pattern: '^\\S(?:[\\s\\S]*\\S)$' },
      dueOn: { bsonType: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      reminderEnabled: { bsonType: 'bool' },
      repeatEveryDays: { bsonType: ['int', 'null'], minimum: 1, maximum: 365 },
      description: { bsonType: 'string', maxLength: 1000 },
      notes: { bsonType: 'string', maxLength: 1000 },
      status: { enum: ['pending', 'completed'] }, completedAt: { bsonType: ['date', 'null'] },
      createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' }
    },
    // Um cuidado por fazer não tem data de realização; um concluído tem de a ter.
    oneOf: [
      { properties: { status: { enum: ['pending'] }, completedAt: { bsonType: 'null' } } },
      { properties: { status: { enum: ['completed'] }, completedAt: { bsonType: 'date' } } }
    ]
  });
  // Índices para as listas por data, os cuidados de um objeto e o histórico.
  await tasks.createIndex({ houseId: 1, dueOn: 1, _id: 1 }, { name: 'tasks_house_date' });
  await tasks.createIndex({ userId: 1, dueOn: 1, _id: 1 }, { name: 'tasks_owner_date' });
  await tasks.createIndex({ objectId: 1 }, { name: 'tasks_object' });
  await tasks.createIndex({ userId: 1, objectId: 1, status: 1, completedAt: -1, _id: -1 }, { name: 'tasks_object_history' });
}
