import { randomInt } from 'node:crypto';
import { withDatabaseTransaction } from '../database.js';
import { buildHouse } from '../models/house.js';
import { checkFields, cleanLine, httpError, parseId } from '../validation.js';
import { lockHouseActor, forbidden } from './house-access.js';

const managers = ['owner', 'manager'];
// Sem 0/O e 1/I, para o código não se confundir ao ser lido em voz alta ou copiado.
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const inviteDays = 7;
const invalidInvite = () => httpError(400, 'Código de convite inválido ou expirado.');
const memberNotFound = () => httpError(404, 'Membro não encontrado.');

// Devolve a casa, os membros e (só para dono e gestor) o convite atual.
export async function getHouse(actor) {
  return withDatabaseTransaction(async (database, session) => {
    const user = await database.collection('users').findOne({ _id: actor._id }, { session });
    const house = user?.houseId && await database.collection('houses').findOne({ _id: user.houseId }, { session });
    if (!house) throw httpError(404, 'Casa não encontrada.');
    const members = await database.collection('users').find(
      { houseId: user.houseId }, { session, projection: { name: 1, email: 1, houseRole: 1 } }
    ).sort({ name: 1, _id: 1 }).toArray();
    return {
      house: { id: house._id.toString(), name: house.name },
      role: user.houseRole,
      members: members.map(member => ({
        id: member._id.toString(), name: member.name, email: member.email, role: member.houseRole
      })),
      ...(managers.includes(user.houseRole) && {
        invite: { code: house.inviteCode, expiresAt: house.inviteExpiresAt }
      })
    };
  });
}

export async function renameHouse(actor, body) {
  checkFields(body, ['name'], 'Envia apenas name.', true);
  const name = cleanLine(body.name, 2, 108, 'O nome da casa deve ter entre 2 e 108 caracteres.');
  await withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor, managers);
    await database.collection('houses').updateOne(
      { _id: actor.houseId }, { $set: { name, updatedAt: new Date() } }, { session }
    );
  });
  return getHouse(actor);
}

// Gera um código de 8 caracteres válido durante 7 dias (substitui o anterior).
export async function createInvite(actor) {
  // O índice único pode detetar, muito raramente, um código repetido: tenta até 3 vezes.
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
    const expiresAt = new Date(Date.now() + inviteDays * 24 * 60 * 60 * 1000);
    try {
      await withDatabaseTransaction(async (database, session) => {
        await lockHouseActor(database, session, actor, managers);
        await database.collection('houses').updateOne(
          { _id: actor.houseId },
          { $set: { inviteCode: code, inviteExpiresAt: expiresAt, updatedAt: new Date() } },
          { session }
        );
      });
      return { code, expiresAt };
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }
  throw httpError(503, 'Não foi possível gerar o convite. Tenta novamente.');
}

// Só se pode entrar noutra casa se a casa atual tiver apenas esta pessoa e estiver vazia.
// A casa antiga é apagada e a pessoa entra como membro.
export async function joinHouse(actor, body) {
  checkFields(body, ['code'], 'Envia apenas code.', true);
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) throw invalidInvite();
  await withDatabaseTransaction(async (database, session) => {
    await lockHouseActor(database, session, actor);
    const target = await database.collection('houses').findOneAndUpdate(
      { inviteCode: code, inviteExpiresAt: { $gt: new Date() } }, { $inc: { referenceVersion: 1 } }, { session }
    );
    if (!target) throw invalidInvite();
    if (target._id.equals(actor.houseId)) throw httpError(409, 'Já pertences a esta casa.');
    const members = await database.collection('users').countDocuments({ houseId: actor.houseId }, { session });
    const object = await database.collection('objects').findOne({ houseId: actor.houseId }, { session });
    const tip = await database.collection('tips').findOne({ houseId: actor.houseId }, { session });
    if (members !== 1 || object || tip) {
      throw httpError(409, 'Para entrar noutra casa, a tua casa tem de estar vazia.');
    }
    await database.collection('users').updateOne(
      { _id: actor._id, houseId: actor.houseId },
      { $set: { houseId: target._id, houseRole: 'member', updatedAt: new Date() } }, { session }
    );
    await database.collection('houses').deleteOne({ _id: actor.houseId }, { session });
  });
  return getHouse(actor);
}

// Quem sai (ou é removido) fica dono de uma casa nova, porque cada conta tem sempre uma casa.
async function moveToNewHouse(database, session, user) {
  const house = buildHouse(user.name);
  const { insertedId } = await database.collection('houses').insertOne(house, { session });
  await database.collection('users').updateOne(
    { _id: user._id, houseId: user.houseId },
    { $set: { houseId: insertedId, houseRole: 'owner', updatedAt: house.updatedAt } }, { session }
  );
}

export async function leaveHouse(actor) {
  await withDatabaseTransaction(async (database, session) => {
    const user = await lockHouseActor(database, session, actor, ['manager', 'member']);
    await moveToNewHouse(database, session, user);
  });
  return getHouse(actor);
}

// Procura outro membro da casa; o dono não pode ser alterado nem removido.
async function findOtherMember(database, session, actor, id) {
  await lockHouseActor(database, session, actor, ['owner']);
  const member = await database.collection('users').findOne({ _id: id, houseId: actor.houseId }, { session });
  if (!member) throw memberNotFound();
  if (member.houseRole === 'owner') throw forbidden();
  return member;
}

export async function updateMember(actor, id, body) {
  checkFields(body, ['role'], 'Envia apenas role.', true);
  if (!['manager', 'member'].includes(body.role)) throw httpError(400, 'Escolhe manager ou member.');
  const _id = parseId(id, 'Identificador de membro inválido.');
  await withDatabaseTransaction(async (database, session) => {
    await findOtherMember(database, session, actor, _id);
    await database.collection('users').updateOne(
      { _id, houseId: actor.houseId }, { $set: { houseRole: body.role, updatedAt: new Date() } }, { session }
    );
  });
  return getHouse(actor);
}

export async function removeMember(actor, id) {
  const _id = parseId(id, 'Identificador de membro inválido.');
  await withDatabaseTransaction(async (database, session) => {
    const member = await findOtherMember(database, session, actor, _id);
    await moveToNewHouse(database, session, member);
  });
}
