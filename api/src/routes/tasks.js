import { Router } from 'express';
import { noStore, requireJson } from '../middleware/common.js';
import { requireAuth } from '../middleware/require-auth.js';
import { requireHouse, requireHouseRole } from '../middleware/require-house.js';
import { createTask, listTasks, listReminders, getTask, completeTask, updateTask, deleteTask } from '../services/tasks.js';

// Rotas dos cuidados. Todos veem; só dono e gestor criam, editam, concluem e eliminam.
const router = Router();
router.use(noStore, requireAuth, requireHouse);
const managers = requireHouseRole('owner', 'manager');

router.post('/', managers, requireJson, async (req, res) => {
  const task = await createTask(req.body, req.auth.user);
  res.location(`/tasks/${task.id}`).status(201).json({ task });
});
router.get('/', async (req, res) => res.json(await listTasks(req.auth.user, req.query)));
// Antes de /:id, para "reminders" não ser lido como um identificador.
router.get('/reminders', async (req, res) => res.json(await listReminders(req.auth.user, req.query)));
router.get('/:id', async (req, res) => res.json({ task: await getTask(req.params.id, req.auth.user) }));
router.post('/:id/complete', managers, requireJson, async (req, res) => {
  res.json({ task: await completeTask(req.params.id, req.body, req.auth.user) });
});
router.patch('/:id', managers, requireJson, async (req, res) => {
  res.json({ task: await updateTask(req.params.id, req.body, req.auth.user) });
});
router.delete('/:id', managers, async (req, res) => {
  await deleteTask(req.params.id, req.auth.user);
  res.status(204).end();
});

export default router;
