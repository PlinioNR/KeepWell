import { checkFields, cleanLine, cleanText, parseDate, parseId } from '../validation.js';

export const parseObjectId = id => parseId(id, 'Identificador de objeto inválido.');

// Data de aquisição opcional: null quando não é indicada.
export function validateAcquiredOn(value) {
  if (value === undefined || value === null) return null;
  return parseDate(value, 'A data de aquisição deve ser uma data válida AAAA-MM-DD, ou null.');
}

// Valida o pedido e devolve o documento a guardar. O dono vem da sessão, nunca do pedido.
export function buildObject(body, userId) {
  checkFields(body, ['name', 'categoryId', 'acquiredOn', 'description'],
    'Envia apenas name, categoryId, acquiredOn e description.');
  const now = new Date();
  return {
    name: cleanLine(body.name, 2, 100, 'O nome do objeto deve ter entre 2 e 100 caracteres.'),
    description: cleanText(body.description, 1000, 'A descrição deve ser texto com até 1000 caracteres.'),
    userId,
    categoryId: parseId(body.categoryId, 'Seleciona uma categoria válida.'),
    acquiredOn: validateAcquiredOn(body.acquiredOn),
    createdAt: now, updatedAt: now
  };
}

// Lista explícita dos campos que saem na resposta da API.
export function toPublicObject(object) {
  return {
    id: object._id.toString(), name: object.name, description: object.description ?? '',
    categoryId: object.categoryId.toString(), acquiredOn: object.acquiredOn ?? null,
    photoUrl: object.photoKey ? `/objects/${object._id}/photo` : null,
    createdAt: object.createdAt, updatedAt: object.updatedAt
  };
}

export async function setupObjects(database) {
  const validator = {
    $jsonSchema: {
      bsonType: 'object', additionalProperties: false,
      anyOf: [{ required: ['userId'] }, { required: ['houseId'] }],
      required: ['name', 'categoryId', 'createdAt', 'updatedAt'],
      properties: {
        _id: { bsonType: 'objectId' },
        referenceVersion: { bsonType: ['int', 'long'], minimum: 0 },
        name: { bsonType: 'string', minLength: 2, maxLength: 100, pattern: '^\\S(?:[\\s\\S]*\\S)$' },
        photoKey: { bsonType: ['string', 'null'], pattern: '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\\.jpg$' },
        description: { bsonType: 'string', maxLength: 1000 },
        acquiredOn: { bsonType: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        houseId: { bsonType: 'objectId' }, createdBy: { bsonType: 'objectId' },
        userId: { bsonType: 'objectId' }, categoryId: { bsonType: 'objectId' },
        createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' }
      }
    }
  };
  const exists = await database.listCollections({ name: 'objects' }).hasNext();
  if (exists) {
    await database.command({ collMod: 'objects', validator, validationLevel: 'strict', validationAction: 'error' });
  } else {
    await database.createCollection('objects', { validator, validationLevel: 'strict', validationAction: 'error' });
  }
  await database.collection('objects').createIndex({ houseId: 1, createdAt: -1, _id: -1 }, { name: 'objects_house_date' });
  await database.collection('objects').createIndex({ userId: 1, createdAt: -1, _id: -1 }, { name: 'objects_owner_date' });
  await database.collection('objects').createIndex({ categoryId: 1 }, { name: 'objects_category' });
}
