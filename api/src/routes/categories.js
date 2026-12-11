import { Router } from 'express';
import { noStore } from '../middleware/common.js';
import { requireAuth } from '../middleware/require-auth.js';
import { categoryIcons } from '../models/category.js';
import { listCategories, getCategory } from '../services/categories.js';

// Categorias fixas (criadas pelo seed): só leitura.
const router = Router();
router.use(noStore, requireAuth);

router.get('/', async (req, res) => res.json({ categories: await listCategories(req.query) }));
// Antes de /:id, para "icons" não ser lido como um identificador.
router.get('/icons', (_req, res) => res.json({ icons: categoryIcons }));
router.get('/:id', async (req, res) => res.json({ category: await getCategory(req.params.id) }));

export default router;
