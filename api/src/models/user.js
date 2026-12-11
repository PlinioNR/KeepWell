import { setupCollection } from '../database.js';
import { cleanLine, httpError } from '../validation.js';

export const normalizeUserName = name => cleanLine(name, 2, 100, 'O nome deve ter entre 2 e 100 caracteres.');

// Email em minúsculas e sem espaços. Verificação básica: não confirma que a caixa de correio existe.
export function normalizeEmail(email) {
  const text = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (text.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) throw httpError(400, 'Indica um email válido.');
  return text;
}

// Recebe um hash já calculado pelo serviço de registo, nunca a palavra-passe.
// Só escolhemos os campos permitidos: nunca copiamos todo o pedido do cliente.
export function buildUser({ name, email, passwordHash } = {}) {
  if (typeof passwordHash !== 'string' || !passwordHash.trim()) {
    throw new Error('É necessário fornecer o hash da palavra-passe.');
  }
  const now = new Date();
  return {
    name: normalizeUserName(name), email: normalizeEmail(email), passwordHash,
    createdAt: now, updatedAt: now
  };
}

// Lista explícita dos campos que podem sair da API: nunca inclui o hash da palavra-passe.
export function toPublicUser(user) {
  return {
    id: user._id.toString(), name: user.name, email: user.email,
    preferences: {
      theme: user.preferences?.theme ?? 'system',
      remindersEnabled: user.preferences?.remindersEnabled ?? false
    },
    ...(user.houseId && { houseId: user.houseId.toString(), houseRole: user.houseRole }),
    createdAt: user.createdAt, updatedAt: user.updatedAt
  };
}

// Regras da coleção no MongoDB (aplicadas pelo "npm run db:setup").
// Repetir aplica as mesmas regras sem apagar documentos nem coleções.
export async function setupUsers(database) {
  const users = await setupCollection(database, 'users', {
    bsonType: 'object', additionalProperties: false,
    required: ['name', 'email', 'passwordHash', 'createdAt', 'updatedAt'],
    // houseId e houseRole existem sempre os dois juntos.
    dependencies: { houseId: ['houseRole'], houseRole: ['houseId'] },
    properties: {
      _id: { bsonType: 'objectId' },
      name: { bsonType: 'string', minLength: 2, maxLength: 100, pattern: '^\\S(?:[\\s\\S]*\\S)$' },
      email: { bsonType: 'string', maxLength: 254, pattern: '^[^\\s@A-Z]+@[^\\s@A-Z]+\\.[^\\s@A-Z]+$' },
      passwordHash: { bsonType: 'string', minLength: 1 },
      role: { enum: ['user', 'admin'] },
      houseId: { bsonType: 'objectId' },
      houseRole: { enum: ['owner', 'manager', 'member'] },
      preferences: {
        bsonType: 'object', additionalProperties: false,
        properties: { theme: { enum: ['system', 'light', 'dark'] }, remindersEnabled: { bsonType: 'bool' } }
      },
      createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' }
    }
  });
  await users.createIndex({ houseId: 1 }, { name: 'users_house' });
  // Cada casa tem no máximo um dono.
  await users.createIndex({ houseId: 1, houseRole: 1 }, {
    unique: true, name: 'users_house_owner_unique',
    partialFilterExpression: { houseRole: 'owner', houseId: { $type: 'objectId' } }
  });
  // Email único sem distinguir maiúsculas: protege contra dois registos ao mesmo tempo com o mesmo email.
  await users.createIndex({ email: 1 }, {
    unique: true, name: 'users_email_unique', collation: { locale: 'en', strength: 2 }
  });
}
