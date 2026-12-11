import { setupCollection } from '../database.js';

// Sessões de login: dados técnicos, separados do perfil do utilizador.
// Regras da coleção no MongoDB (aplicadas pelo "npm run db:setup").
export async function setupSessions(database) {
  const sessions = await setupCollection(database, 'sessions', {
    bsonType: 'object', additionalProperties: false,
    required: ['userId', 'tokenHash', 'createdAt', 'expiresAt'],
    properties: {
      _id: { bsonType: 'objectId' },
      userId: { bsonType: 'objectId' },
      tokenHash: { bsonType: 'string', pattern: '^[a-f0-9]{64}$' },
      createdAt: { bsonType: 'date' }, expiresAt: { bsonType: 'date' }
    }
  });
  await sessions.createIndex({ tokenHash: 1 }, { unique: true, name: 'sessions_token_unique' });
  // Índice TTL: o MongoDB apaga as sessões expiradas em segundo plano (a API também verifica a data).
  await sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'sessions_expiry' });
}
