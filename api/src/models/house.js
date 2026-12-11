import { setupCollection } from '../database.js';

// Casa inicial criada no registo: "Casa de <primeiro nome>", ainda sem convite.
export function buildHouse(ownerName) {
  const firstName = ownerName.trim().split(/\s+/u, 1)[0];
  const now = new Date();
  return {
    name: `Casa de ${firstName}`,
    inviteCode: null,
    inviteExpiresAt: null,
    createdAt: now,
    updatedAt: now
  };
}

// Regras da coleção no MongoDB (aplicadas pelo "npm run db:setup").
export async function setupHouses(database) {
  const houses = await setupCollection(database, 'houses', {
    bsonType: 'object', additionalProperties: false,
    required: ['name', 'inviteCode', 'inviteExpiresAt', 'createdAt', 'updatedAt'],
    properties: {
      _id: { bsonType: 'objectId' },
      referenceVersion: { bsonType: ['int', 'long', 'double'] },
      name: { bsonType: 'string', minLength: 2, maxLength: 108 },
      inviteCode: { bsonType: ['string', 'null'], pattern: '^[A-HJ-NP-Z2-9]{8}$' },
      inviteExpiresAt: { bsonType: ['date', 'null'] },
      createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' }
    }
  });
  // Dois convites ativos nunca podem ter o mesmo código (casas sem convite ficam de fora).
  await houses.createIndex({ inviteCode: 1 }, {
    name: 'houses_invite_code_unique', unique: true,
    partialFilterExpression: { inviteCode: { $type: 'string' } }
  });
}
