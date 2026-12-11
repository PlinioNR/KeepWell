import { Router } from 'express';
import { noStore, requireJson } from '../middleware/common.js';
import { requireAuth } from '../middleware/require-auth.js';
import { requireHouse, requireHouseRole } from '../middleware/require-house.js';
import { listTips, getTip, createTip, updateTip, deleteTip } from '../services/tips.js';

// Rotas das dicas de cada objeto. Todos veem; só dono e gestor criam, editam e eliminam.
const router = Router();
router.use(noStore, requireAuth, requireHouse);
const managers = requireHouseRole('owner', 'manager');
const houseScope = req => ({ houseId: req.auth.user.houseId });

router.get('/', async (req, res) => res.json(await listTips(req.query, houseScope(req))));
router.get('/:id', async (req, res) => res.json({ tip: await getTip(req.params.id, houseScope(req)) }));
router.post('/', managers, requireJson, async (req, res) => {
  const tip = await createTip(req.body, req.auth.user);
  res.location(`/tips/${tip.id}`).status(201).json({ tip });
});
router.patch('/:id', managers, requireJson, async (req, res) => {
  res.json({ tip: await updateTip(req.params.id, req.body, req.auth.user) });
});
router.delete('/:id', managers, async (req, res) => {
  await deleteTip(req.params.id, req.auth.user);
  res.status(204).end();
});

export default router;
