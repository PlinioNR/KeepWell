import { getDatabase } from '../database.js';
import { toPublicUser } from '../models/user.js';
import { checkFields, httpError } from '../validation.js';

export async function updatePreferences(userId, body) {
  checkFields(body, ['theme', 'remindersEnabled'], 'Envia theme e/ou remindersEnabled.', true);
  const { theme, remindersEnabled } = body;
  if (theme !== undefined && !['system', 'light', 'dark'].includes(theme)) {
    throw httpError(400, 'O tema deve ser system, light ou dark.');
  }
  if (remindersEnabled !== undefined && typeof remindersEnabled !== 'boolean') {
    throw httpError(400, 'remindersEnabled deve ser true ou false.');
  }
  // Grava cada preferência no seu campo, para não apagar a outra se não for enviada.
  const changes = { updatedAt: new Date() };
  for (const key of Object.keys(body)) changes[`preferences.${key}`] = body[key];

  const user = await getDatabase().collection('users').findOneAndUpdate(
    { _id: userId }, { $set: changes }, { returnDocument: 'after' }
  );
  if (!user) throw httpError(404, 'Conta não encontrada.');
  return toPublicUser(user);
}
