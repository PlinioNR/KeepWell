import express from 'express';
import multer from 'multer';
import { pingDatabase } from './database.js';
import { checkPhotoStorage } from './storage/photo-files.js';
import { noStore } from './middleware/common.js';
import { requireAuth } from './middleware/require-auth.js';
import { requireHouse, requireHouseRole } from './middleware/require-house.js';
import authRoutes from './routes/auth.js';
import houseRoutes from './routes/houses.js';
import categoryRoutes from './routes/categories.js';
import objectRoutes from './routes/objects.js';
import taskRoutes from './routes/tasks.js';
import tipRoutes from './routes/tips.js';
import notificationRoutes from './routes/notifications.js';

// O Express recebe os pedidos HTTP e encaminha-os para as rotas da API.
const app = express();

// CORS: só a app Flutter a correr no browser deste computador (localhost, qualquer porta)
// pode chamar a API a partir de uma página web. A app Android não precisa disto.
const localOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/;
app.use((req, res, next) => {
  res.vary('Origin');
  const origin = req.get('Origin');
  if (!localOrigin.test(origin ?? '')) return next();
  res.set('Access-Control-Allow-Origin', origin);
  // Pedido de verificação que o browser faz antes do pedido real.
  if (req.method === 'OPTIONS' && req.get('Access-Control-Request-Method')) {
    res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    return res.sendStatus(204);
  }
  next();
});

// Converte o corpo JSON em req.body. O limite recusa corpos demasiado grandes.
app.use(express.json({ limit: '100kb' }));

// Confirma só que o servidor responde.
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'keepwell-api' }));

// Confirma que a base de dados responde.
app.get('/health/database', async (_req, res) => {
  try {
    await pingDatabase();
    res.json({ status: 'ok', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
});

// Confirma que se consegue gravar fotografias. Escreve no disco, por isso só o dono da casa pode usar.
app.get('/health/storage', noStore, requireAuth, requireHouse, requireHouseRole('owner'), async (_req, res) => {
  try {
    await checkPhotoStorage();
    res.json({ status: 'ok', storage: 'available' });
  } catch {
    res.status(503).json({ status: 'error', storage: 'unavailable' });
  }
});

app.use('/auth', authRoutes);
app.use('/house', houseRoutes);
app.use('/categories', categoryRoutes);
app.use('/objects', objectRoutes);
app.use('/tasks', taskRoutes);
app.use('/tips', tipRoutes);
app.use('/notifications', notificationRoutes);

// Rota que não existe: responde também em JSON.
app.use((_req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

// Erros previstos pela API (lançados com httpError) e erros conhecidos das bibliotecas.
const expectedStatus = [400, 401, 403, 404, 409, 413, 415, 502, 503, 504];

// Tratador de erros: o Express reconhece-o por ter quatro argumentos.
// Nunca envia detalhes internos do servidor para o cliente.
app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    return error.code === 'LIMIT_FILE_SIZE'
      ? res.status(413).json({ error: 'A fotografia deve ter no máximo 5 MiB.' })
      : res.status(400).json({ error: 'Envia apenas um ficheiro no campo photo, sem outros campos.' });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'O corpo do pedido contém JSON inválido.' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'O corpo do pedido excede o tamanho permitido.' });
  }
  if (expectedStatus.includes(error.status)) {
    return res.status(error.status).json({ error: error.message });
  }
  console.error('Erro interno ao processar o pedido.');
  res.status(500).json({ error: 'Erro interno do servidor.' });
});

export default app;
