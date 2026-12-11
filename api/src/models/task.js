import { checkFields, cleanLine, cleanText, httpError, parseDate, parseId } from '../validation.js';

export const parseTaskId = id => parseId(id, 'Identificador de cuidado inválido.');
export const validateTaskDate = value => parseDate(value, 'A data prevista deve ser uma data válida AAAA-MM-DD.');

// Valida o pedido e devolve o cuidado a guardar.
// O estado e as datas internas são definidos pelo servidor, nunca pelo cliente.
export function buildTask(body, userId) {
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
    userId,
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

export async function setupTasks(database) {
  const validator = {
    $jsonSchema: {
      bsonType: 'object', additionalProperties: false,
      anyOf: [{ required: ['userId'] }, { required: ['houseId'] }],
      required: ['objectId', 'title', 'dueOn', 'status', 'completedAt', 'createdAt', 'updatedAt'],
      properties: {
        _id: { bsonType: 'objectId' }, objectId: { bsonType: 'objectId' }, userId: { bsonType: 'objectId' },
        houseId: { bsonType: 'objectId' },
        title: { bsonType: 'string', minLength: 2, maxLength: 120, pattern: '^\\S(?:[\\s\\S]*\\S)$' },
        dueOn: { bsonType: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        reminderEnabled: { bsonType: 'bool' },
        repeatEveryDays: { bsonType: ['int', 'null'], minimum: 1, maximum: 365 },
        description: { bsonType: 'string', maxLength: 1000 },
        notes: { bsonType: 'string', maxLength: 1000 },
        status: { enum: ['pending', 'completed'] }, completedAt: { bsonType: ['date', 'null'] },
        createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' }
      },
      // Uma tarefa pendente não tem data de realização; uma concluída tem de a ter.
      oneOf: [
        { properties: { status: { enum: ['pending'] }, completedAt: { bsonType: 'null' } } },
        { properties: { status: { enum: ['completed'] }, completedAt: { bsonType: 'date' } } }
      ]
    }
  };
  const exists = await database.listCollections({ name: 'tasks' }).hasNext();
  if (exists) {
    await database.command({ collMod: 'tasks', validator, validationLevel: 'strict', validationAction: 'error' });
  } else {
    await database.createCollection('tasks', { validator, validationLevel: 'strict', validationAction: 'error' });
  }
  await database.collection('tasks').createIndex({ houseId: 1, dueOn: 1, _id: 1 }, { name: 'tasks_house_date' });
  await database.collection('tasks').createIndex({ userId: 1, dueOn: 1, _id: 1 }, { name: 'tasks_owner_date' });
  await database.collection('tasks').createIndex({ objectId: 1 }, { name: 'tasks_object' });
  await database.collection('tasks').createIndex({ userId: 1, objectId: 1, status: 1, completedAt: -1, _id: -1 }, { name: 'tasks_object_history' });
}
