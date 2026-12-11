import { withDatabaseTransaction } from '../database.js';
import { buildHouse } from '../models/house.js';
import { buildUser, toPublicUser } from '../models/user.js';
import { hashPassword, validatePassword } from '../security/password.js';
import { checkFields, httpError } from '../validation.js';

// Só valida e normaliza: não calcula o hash nem escreve na BD.
export function validateRegistration(body) {
  checkFields(body, ['name', 'email', 'password'], 'O registo aceita apenas name, email e password.');
  validatePassword(body.password);
  // Reutiliza as regras do modelo antes de gastar tempo a calcular o hash real.
  const { name, email } = buildUser({ name: body.name, email: body.email, passwordHash: 'validation-only' });
  return { name, email, password: body.password };
}

// Cria a conta e a casa inicial (com a pessoa como dona) na mesma transação.
export async function registerUser(body) {
  const { name, email, password } = validateRegistration(body);
  const user = buildUser({ name, email, passwordHash: await hashPassword(password) });
  try {
    return await withDatabaseTransaction(async (database, session) => {
      const { insertedId: houseId } = await database.collection('houses').insertOne(buildHouse(user.name), { session });
      const owner = { ...user, houseId, houseRole: 'owner' };
      const { insertedId } = await database.collection('users').insertOne(owner, { session });
      return toPublicUser({ ...owner, _id: insertedId });
    });
  } catch (error) {
    // O índice único do email impede duplicados, mesmo com pedidos ao mesmo tempo.
    if (error.code === 11000) throw httpError(409, 'Já existe uma conta com este email.');
    throw error;
  }
}
