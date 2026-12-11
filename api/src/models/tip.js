import { setupCollection } from '../database.js';

// Regras da coleção no MongoDB (aplicadas pelo "npm run db:setup").
// categoryId só existe nas dicas antigas (por categoria), anteriores às dicas por objeto.
export async function setupTips(database) {
  const tips = await setupCollection(database, 'tips', {
    bsonType: 'object', additionalProperties: false,
    anyOf: [{ required: ['categoryId'] }, { required: ['houseId', 'objectId'] }],
    required: ['title', 'text', 'createdAt', 'updatedAt'],
    properties: {
      _id: { bsonType: 'objectId' },
      categoryId: { bsonType: 'objectId' }, houseId: { bsonType: 'objectId' }, objectId: { bsonType: 'objectId' },
      videoUrl: { bsonType: ['string', 'null'], maxLength: 2048, pattern: '^https?://' },
      title: { bsonType: 'string', minLength: 2, maxLength: 120 },
      text: { bsonType: 'string', minLength: 1, maxLength: 3000 },
      createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' }
    }
  });
  await tips.createIndex({ houseId: 1, objectId: 1, title: 1, _id: 1 }, { name: 'tips_house_object' });
}

// Lista explícita dos campos que saem na resposta da API.
export function toPublicTip({ _id, objectId, title, text, videoUrl, createdAt, updatedAt }) {
  return { id: _id.toString(), objectId: objectId.toString(), title, text, videoUrl: videoUrl ?? null, createdAt, updatedAt };
}
