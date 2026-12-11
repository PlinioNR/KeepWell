import { ObjectId } from 'mongodb';

// Ajudas partilhadas para validar o que o cliente envia.
// Os erros levam um código HTTP; o tratador de erros do app.js devolve-o em JSON.

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

// Converte o texto de um id (24 caracteres hexadecimais) num ObjectId do MongoDB.
export function parseId(value, message) {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value)) throw httpError(400, message);
  return new ObjectId(value);
}

// Confirma que o corpo (ou a query) é um objeto só com campos permitidos.
// notEmpty = true exige pelo menos um campo (usado nos PATCH).
export function checkFields(body, allowed, message, notEmpty = false) {
  const valid = body && typeof body === 'object' && !Array.isArray(body) &&
    Object.keys(body).every(key => allowed.includes(key)) &&
    (!notEmpty || Object.keys(body).length > 0);
  if (!valid) throw httpError(400, message);
}

// Conta caracteres como uma pessoa os vê ("á" ou um emoji contam como 1).
const length = text => [...text].length;

// Texto de uma linha (nome, título): tira espaços nas pontas e junta espaços repetidos.
export function cleanLine(value, min, max, message) {
  const text = typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
  if (length(text) < min || length(text) > max) throw httpError(400, message);
  return text;
}

// Texto com parágrafos (descrição, notas): só tira espaços nas pontas. Se faltar, fica ''.
export function cleanText(value = '', max, message, min = 0) {
  if (typeof value !== 'string') throw httpError(400, message);
  const text = value.trim();
  if (length(text) < min || length(text) > max) throw httpError(400, message);
  return text;
}

// Data de calendário AAAA-MM-DD, sem hora (evita mudar de dia por causa do fuso horário).
// Rejeita datas que não existem, como 2026-02-30.
export function parseDate(value, message) {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw httpError(400, message);
  }
  return value;
}

// Pesquisa por texto literal: os símbolos especiais são escapados,
// por isso o cliente não consegue enviar uma expressão regular ou um filtro.
export function parseSearch(value, max) {
  if (value === undefined) return null;
  if (typeof value !== 'string') throw httpError(400, 'A pesquisa deve ser um texto único.');
  const text = value.trim().replace(/\s+/gu, ' ');
  if (length(text) > max) throw httpError(400, `A pesquisa deve ter no máximo ${max} caracteres.`);
  return text ? { $regex: text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } : null;
}

// Paginação das listas: page e pageSize chegam como texto na query.
// otherFields são os restantes parâmetros que a rota aceita; os outros são rejeitados.
export function parsePagination(query = {}, otherFields = []) {
  const allowed = ['page', 'pageSize', ...otherFields];
  checkFields(query, allowed, `Parâmetros permitidos: ${allowed.join(', ')}.`);
  const number = (value, fallback, max) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > max) {
      throw httpError(400, 'Paginação inválida. Usa page positivo e pageSize entre 1 e 100.');
    }
    return Number(value);
  };
  return { page: number(query.page, 1, 1000000), pageSize: number(query.pageSize, 20, 100) };
}
