import { validateLogin } from './authentication.js';
import { verifyPassword } from '../security/password.js';
import { getDatabase } from '../database.js';
import { normalizeUserName, toPublicUser } from '../models/user.js';
import { checkFields, httpError } from '../validation.js';

export async function updateProfile(userId, body) {
  checkFields(body, ['name'], 'Envia apenas name.', true);
  const user = await getDatabase().collection('users').findOneAndUpdate(
    { _id: userId }, { $set: { name: normalizeUserName(body.name), updatedAt: new Date() } }, { returnDocument: 'after' }
  );
  if (!user) throw httpError(404, 'Conta não encontrada.');
  return toPublicUser(user);
}

// Mudar o email exige a palavra-passe atual.
export async function updateEmail(user, body) {
  const { email, password } = validateLogin(body);
  if (!await verifyPassword(password, user.passwordHash)) throw httpError(401, 'Palavra-passe atual incorreta.');
  try {
    // O filtro confirma que o email e a palavra-passe não mudaram entretanto.
    const updated = await getDatabase().collection('users').findOneAndUpdate(
      { _id: user._id, passwordHash: user.passwordHash, email: user.email },
      { $set: { email, updatedAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!updated) throw httpError(409, 'A conta foi alterada entretanto. Tenta novamente.');
    return toPublicUser(updated);
  } catch (error) {
    if (error.code === 11000) throw httpError(409, 'Este email já está em uso.');
    throw error;
  }
}
