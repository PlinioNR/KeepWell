import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { buildObject, toPublicObject } from '../src/models/object.js';
import { parsePagination } from '../src/validation.js';
const houseId = new ObjectId();
const categoryId = new ObjectId().toString();

test('a casa vem do argumento interno e não pode ser escolhida no pedido', () => {
  const object = buildObject({ name: ' Portátil  pessoal ', categoryId }, houseId);
  assert.equal(object.name, 'Portátil pessoal');
  assert.equal(object.houseId, houseId);
  assert.equal(object.categoryId.toString(), categoryId);
  assert.throws(() => buildObject({ name: 'Teste', categoryId, houseId: new ObjectId().toString() }, houseId), { status: 400 });
  for (const body of [null, [], {}, { name: 'a', categoryId }, { name: 'Teste', categoryId: { $ne: null } }]) {
    assert.throws(() => buildObject(body, houseId), { status: 400 });
  }
});

test('a representação pública não inclui campos internos', () => {
  const object = { ...buildObject({ name: 'Teste', categoryId }, houseId), _id: new ObjectId(), secret: 'interno' };
  const result = toPublicObject(object);
  assert.equal(result.categoryId, categoryId);
  assert.ok(!('houseId' in result));
  assert.ok(!('secret' in result));
});

test('limita a paginação e rejeita parâmetros com tipos incorretos', () => {
  assert.deepEqual(parsePagination(), { page: 1, pageSize: 20 });
  assert.deepEqual(parsePagination({ page: '2', pageSize: '100' }), { page: 2, pageSize: 100 });
  for (const query of [{ page: '0' }, { page: '-1' }, { pageSize: '101' }, { page: ['1','2'] }, { houseId: 'externo' }]) {
    assert.throws(() => parsePagination(query), { status: 400 });
  }
});

// O service junta a casa a este filtro; aqui só se testam a pesquisa e a categoria.
test('combina categoria e pesquisa literal sem aceitar operadores do cliente', async () => {
  const { parseObjectFilters } = await import('../src/services/objects.js');
  assert.deepEqual(parseObjectFilters({}), {});
  assert.deepEqual(parseObjectFilters({ search: '  ', categoryId: '' }), {});
  const filter = parseObjectFilters({ search: '  Câmara   (A+B).01  ', categoryId });
  assert.equal(filter.categoryId.toString(), categoryId);
  const regex = new RegExp(filter.name.$regex, filter.name.$options);
  assert.ok(regex.test('Câmara (A+B).01'));
  assert.ok(!regex.test('Câmara AAABx01'));
  for (const text of ['.', '*', '+', '?', '^', '$', '[', ']', '(', ')', '{', '}', '|', '\\']) {
    const literal = parseObjectFilters({ search: text }).name;
    assert.ok(new RegExp(literal.$regex, literal.$options).test(text));
    assert.ok(!new RegExp(literal.$regex, literal.$options).test('texto-sem-simbolos'));
  }
  for (const query of [{ search: ['a','b'] }, { search: { $ne: null } }, { search: 'x'.repeat(101) },
    { categoryId: ['a','b'] }, { categoryId: { $ne: null } }, { categoryId: 'invalido' }]) {
    assert.throws(() => parseObjectFilters(query), { status: 400 });
  }
});

test('a data de aquisição valida o calendário, aceita null e mantém a data sem fuso horário', async () => {
  const { validateAcquiredOn } = await import('../src/models/object.js');
  assert.equal(validateAcquiredOn('2024-02-29'), '2024-02-29');
  assert.equal(validateAcquiredOn(null), null);
  assert.equal(validateAcquiredOn(undefined), null);
  for (const value of ['2025-02-29', '2026-02-30', '2026-13-01', '2026-00-01', '2026-01-00', '03/11/2026', '', 20260101, {}]) {
    assert.throws(() => validateAcquiredOn(value), { status: 400 });
  }
  const object = buildObject({ name: 'Computador', categoryId, acquiredOn: '2023-07-03' }, houseId);
  assert.equal(object.acquiredOn, '2023-07-03');
  assert.equal(toPublicObject({ ...object, _id: new ObjectId() }).acquiredOn, '2023-07-03');
});

test('a descrição é opcional, preserva parágrafos e rejeita tipos ou tamanhos inválidos', () => {
  const input = { name: 'Computador', categoryId };
  assert.equal(buildObject(input, houseId).description, '');
  assert.equal(buildObject({ ...input, description: '  Primeira linha\nSegunda linha  ' }, houseId).description, 'Primeira linha\nSegunda linha');
  assert.equal(buildObject({ ...input, description: '' }, houseId).description, '');
  assert.equal(buildObject({ ...input, description: 'á'.repeat(1000) }, houseId).description.length, 1000);
  for (const description of [null, 123, [], {}, 'x'.repeat(1001)]) {
    assert.throws(() => buildObject({ ...input, description }, houseId), { status: 400 });
  }
  const legacy = { ...buildObject(input, houseId), _id: new ObjectId() };
  delete legacy.description;
  assert.equal(toPublicObject(legacy).description, '');
});
