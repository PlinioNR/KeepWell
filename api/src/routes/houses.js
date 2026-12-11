import { Router } from 'express';
import { noStore, requireJson, limitRequests } from '../middleware/common.js';
import { requireAuth } from '../middleware/require-auth.js';
import { requireHouse, requireHouseRole } from '../middleware/require-house.js';
import { getHouse, renameHouse, createInvite, joinHouse, leaveHouse, updateMember, removeMember } from '../services/houses.js';

// Rotas da casa: membros, papéis e convites.
const router = Router();
router.use(noStore, requireAuth, requireHouse);

const managers = requireHouseRole('owner', 'manager');
const ownerOnly = requireHouseRole('owner');
const inviteLimit = limitRequests(20, 'Demasiadas tentativas de convite. Tenta novamente mais tarde.', true);

router.get('/', async (req, res) => res.json(await getHouse(req.auth.user)));
router.patch('/', managers, requireJson, async (req, res) => res.json(await renameHouse(req.auth.user, req.body)));
router.post('/invite', managers, inviteLimit, async (req, res) => res.json(await createInvite(req.auth.user)));
router.post('/join', inviteLimit, requireJson, async (req, res) => res.json(await joinHouse(req.auth.user, req.body)));
// O dono não pode sair: tem de continuar a haver um dono na casa.
router.post('/leave', requireHouseRole('manager', 'member'), async (req, res) => res.json(await leaveHouse(req.auth.user)));
router.patch('/members/:userId', ownerOnly, requireJson, async (req, res) => {
  res.json(await updateMember(req.auth.user, req.params.userId, req.body));
});
router.delete('/members/:userId', ownerOnly, async (req, res) => {
  await removeMember(req.auth.user, req.params.userId);
  res.status(204).end();
});

export default router;
