import { ObjectId } from 'mongodb';
import { httpError } from '../validation.js';

// Os filtros são construídos a partir do utilizador autenticado.
export function scopeFor(actor) {
  return actor.houseId ? { houseId: actor.houseId } : { userId: actor };
}

export const forbidden = () => httpError(403, 'Não tens permissão para esta ação.');

// Confirma, dentro da transação, que a pessoa ainda pertence à casa e tem um dos papéis.
// Também escreve na pessoa e na casa: se outra transação mudar os membros ao mesmo tempo,
// o MongoDB deteta o conflito e o driver repete uma delas com o estado atualizado.
export async function lockHouseActor(database, session, actor, roles = ['owner', 'manager', 'member']) {
  if (actor instanceof ObjectId) return actor;
  const current = await database.collection('users').findOneAndUpdate(
    { _id: actor._id, houseId: actor.houseId },
    { $currentDate: { updatedAt: true } },
    { session, returnDocument: 'after' }
  );
  if (!current || !roles.includes(current.houseRole)) throw forbidden();
  const house = await database.collection('houses').findOneAndUpdate(
    { _id: current.houseId }, { $inc: { referenceVersion: 1 } }, { session }
  );
  if (!house) throw httpError(409, 'A casa já não existe. Inicia sessão novamente.');
  return current;
}
