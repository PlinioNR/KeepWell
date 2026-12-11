import { Router } from 'express';
import { noStore } from '../middleware/common.js';
import { requireAuth } from '../middleware/require-auth.js';
import { requireHouse } from '../middleware/require-house.js';
import { listNotifications } from '../services/notifications.js';

const router = Router();
router.get('/', noStore, requireAuth, requireHouse, async (req, res) => res.json(await listNotifications(req.auth.user)));

export default router;
