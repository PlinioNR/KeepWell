import { Router } from 'express';
import { noStore, requireJson, requireMultipart, limitRequests } from '../middleware/common.js';
import { requireAuth } from '../middleware/require-auth.js';
import { requireHouse } from '../middleware/require-house.js';
import { receivePhoto, limitPhotoConcurrency } from '../middleware/receive-photo.js';
import { createObject, listObjects, getObject, updateObject, deleteObject } from '../services/objects.js';
import { requirePhotoUploadAccess, saveObjectPhoto, getObjectPhoto, deleteObjectPhoto } from '../services/object-photos.js';
import { analyzeObjectPhoto } from '../services/object-photo-analysis.js';
import { listObjectHistory } from '../services/tasks.js';

// Rotas dos objetos, das fotografias e do histórico. Todos os membros da casa podem gerir objetos.
const router = Router();
router.use(noStore, requireAuth, requireHouse);

const tryAgain = 'Tenta novamente dentro de 15 minutos.';
const photoLimit = limitRequests(30, `Demasiados envios de fotografias. ${tryAgain}`);
const analysisLimit = limitRequests(10, `Demasiados pedidos de análise. ${tryAgain}`, true);

router.post('/', requireJson, async (req, res) => {
  const object = await createObject(req.body, req.auth.user);
  res.location(`/objects/${object.id}`).status(201).json({ object });
});
router.get('/', async (req, res) => res.json(await listObjects(req.auth.user, req.query)));
router.get('/:id', async (req, res) => res.json({ object: await getObject(req.params.id, req.auth.user) }));
router.patch('/:id', requireJson, async (req, res) => {
  res.json({ object: await updateObject(req.params.id, req.body, req.auth.user) });
});
router.delete('/:id', async (req, res) => {
  await deleteObject(req.params.id, req.auth.user);
  res.status(204).end();
});

// Sugestão de nome, categoria e cuidados a partir da fotografia (Gemini).
router.post('/photo-analysis', analysisLimit, limitPhotoConcurrency, requireMultipart, receivePhoto, async (req, res) => {
  res.json(await analyzeObjectPhoto(req.file?.buffer));
});
router.put('/:id/photo', photoLimit, requirePhotoUploadAccess, limitPhotoConcurrency, requireMultipart, receivePhoto, async (req, res) => {
  res.json({ object: await saveObjectPhoto(req.params.id, req.file?.buffer, req.auth.user) });
});
router.get('/:id/photo', async (req, res) => {
  const image = await getObjectPhoto(req.params.id, req.auth.user);
  // Impede o browser de tentar adivinhar outro tipo de ficheiro.
  res.set('X-Content-Type-Options', 'nosniff');
  res.type('image/jpeg').send(image);
});
router.delete('/:id/photo', async (req, res) => {
  await deleteObjectPhoto(req.params.id, req.auth.user);
  res.status(204).end();
});
router.get('/:id/history', async (req, res) => res.json(await listObjectHistory(req.params.id, req.auth.user, req.query)));

export default router;
