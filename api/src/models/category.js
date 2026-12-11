import { setupCollection } from '../database.js';
import { cleanLine, cleanText, httpError } from '../validation.js';

// Catálogo de ícones: o Flutter associa cada chave ao respetivo ícone Lucide.
export const categoryIcons = ['package', 'plug', 'armchair', 'bike', 'shirt', 'wrench', 'laptop', 'car'];

// Valida e devolve a categoria a guardar (as categorias são criadas pelo seed).
export function buildCategory({ name, icon = 'package', description = '' } = {}) {
  if (!categoryIcons.includes(icon)) throw httpError(400, 'Seleciona um ícone válido do catálogo.');
  const now = new Date();
  return {
    name: cleanLine(name, 2, 60, 'O nome da categoria deve ter entre 2 e 60 caracteres.'),
    icon,
    description: cleanText(description, 500, 'A descrição deve ser texto com até 500 caracteres.'),
    createdAt: now, updatedAt: now
  };
}

// Categorias antigas podem não ter ícone ou descrição: usa os valores por defeito.
export function toPublicCategory(category) {
  return {
    id: category._id.toString(), name: category.name,
    icon: category.icon ?? 'package', description: category.description ?? '',
    createdAt: category.createdAt, updatedAt: category.updatedAt
  };
}

// Regras da coleção no MongoDB (aplicadas pelo "npm run db:setup").
export async function setupCategories(database) {
  const categories = await setupCollection(database, 'categories', {
    bsonType: 'object', additionalProperties: false,
    required: ['name', 'createdAt', 'updatedAt'],
    properties: {
      _id: { bsonType: 'objectId' },
      referenceVersion: { bsonType: ['int', 'long'], minimum: 0 },
      icon: { enum: categoryIcons },
      description: { bsonType: 'string', maxLength: 500 },
      name: { bsonType: 'string', minLength: 2, maxLength: 60, pattern: '^\\S(?:[\\s\\S]*\\S)$' },
      createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' }
    }
  });
  // Nome único sem distinguir maiúsculas de minúsculas (mas distingue acentos).
  await categories.createIndex({ name: 1 }, {
    name: 'categories_name_unique', unique: true, collation: { locale: 'pt', strength: 2 }
  });
}
