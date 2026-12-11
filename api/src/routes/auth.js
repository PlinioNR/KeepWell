import { Router } from 'express';
import { noStore, requireJson, limitRequests } from '../middleware/common.js';
import { requireAuth } from '../middleware/require-auth.js';
import { registerUser } from '../services/registration.js';
import { loginUser, logoutSession } from '../services/authentication.js';
import { updateEmail, updateProfile } from '../services/profile.js';
import { updatePreferences } from '../services/preferences.js';
import { toPublicUser } from '../models/user.js';

// Rotas da conta: registo, login, perfil e logout.
const router = Router();
router.use(noStore);

const tryAgain = 'Tenta novamente dentro de 15 minutos.';
const registrationLimit = limitRequests(10, `Demasiadas tentativas de registo. ${tryAgain}`);
const loginLimit = limitRequests(20, `Demasiadas tentativas de login. ${tryAgain}`);
const emailChangeLimit = limitRequests(10, `Demasiadas tentativas de alteração de email. ${tryAgain}`);

router.post('/register', registrationLimit, requireJson, async (req, res) => {
  res.status(201).json({ user: await registerUser(req.body) });
});
router.post('/login', loginLimit, requireJson, async (req, res) => {
  res.json(await loginUser(req.body));
});
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: toPublicUser(req.auth.user) });
});
router.patch('/me', requireAuth, requireJson, async (req, res) => {
  res.json({ user: await updateProfile(req.auth.user._id, req.body) });
});
router.patch('/me/email', requireAuth, emailChangeLimit, requireJson, async (req, res) => {
  res.json({ user: await updateEmail(req.auth.user, req.body) });
});
router.patch('/me/preferences', requireAuth, requireJson, async (req, res) => {
  res.json({ user: await updatePreferences(req.auth.user._id, req.body) });
});
router.post('/logout', requireAuth, async (req, res) => {
  await logoutSession(req.auth.sessionId);
  res.status(204).end();
});

export default router;
