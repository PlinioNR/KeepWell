import { getDatabase, withDatabaseTransaction } from '../database.js';
import { buildCategory, toPublicCategory } from '../models/category.js';
import { checkFields, httpError, parseId, parseSearch } from '../validation.js';

const notFound = () => httpError(404, 'Categoria não encontrada.');

export const parseCategoryId = id => parseId(id, 'Identificador de categoria inválido.');

// Valida uma categoria nova ou, com current, junta as alterações à categoria atual.
export function validateCategoryInput(body, current) {
  checkFields(body, ['name', 'icon', 'description'], 'Envia name, icon e/ou description, sem campos adicionais.', true);
  return buildCategory(current
    ? { name: current.name, icon: current.icon ?? 'package', description: current.description ?? '', ...body }
    : body);
}

// O índice único do nome devolve o código 11000 quando o nome já existe.
function duplicateError(error) {
  return error.code === 11000 ? httpError(409, 'Já existe uma categoria com este nome.') : error;
}

export function parseCategorySearch(query = {}) {
  checkFields(query, ['search'], 'Usa apenas search com um texto único.');
  const name = parseSearch(query.search, 60);
  return name ? { name } : {};
}

export async function listCategories(query = {}) {
  const categories = await getDatabase().collection('categories')
    .find(parseCategorySearch(query)).collation({ locale: 'pt', strength: 2 }).sort({ name: 1 }).toArray();
  return categories.map(toPublicCategory);
}

export async function getCategory(id) {
  const category = await getDatabase().collection('categories').findOne({ _id: parseCategoryId(id) });
  if (!category) throw notFound();
  return toPublicCategory(category);
}

export async function createCategory(body) {
  const category = validateCategoryInput(body);
  try {
    const result = await getDatabase().collection('categories').insertOne(category);
    return toPublicCategory({ ...category, _id: result.insertedId });
  } catch (error) { throw duplicateError(error); }
}

export async function updateCategory(id, body) {
  const _id = parseCategoryId(id);
  const collection = getDatabase().collection('categories');
  const current = await collection.findOne({ _id });
  if (!current) throw notFound();
  const category = validateCategoryInput(body, current);
  // Grava só os campos enviados.
  const changes = { updatedAt: category.updatedAt };
  for (const key of Object.keys(body)) changes[key] = category[key];
  try {
    const updated = await collection.findOneAndUpdate({ _id }, { $set: changes }, { returnDocument: 'after' });
    if (!updated) throw notFound();
    return toPublicCategory(updated);
  } catch (error) { throw duplicateError(error); }
}

export async function deleteCategory(id) {
  const _id = parseCategoryId(id);
  return withDatabaseTransaction(async (database, session) => {
    // Escreve na categoria (referenceVersion) tal como a criação de objetos:
    // assim as duas transações não podem passar ao mesmo tempo e não ficam objetos órfãos.
    const category = await database.collection('categories').findOneAndUpdate(
      { _id }, { $inc: { referenceVersion: 1 } }, { session, projection: { _id: 1 } }
    );
    if (!category) throw notFound();
    const object = await database.collection('objects').findOne({ categoryId: _id }, { session, projection: { _id: 1 } });
    const tip = await database.collection('tips').findOne({ categoryId: _id }, { session, projection: { _id: 1 } });
    if (object || tip) throw httpError(409, 'A categoria está associada a objetos ou dicas e não pode ser eliminada.');
    await database.collection('categories').deleteOne({ _id }, { session });
  });
}
