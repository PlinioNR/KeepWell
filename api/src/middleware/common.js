import { rateLimit } from 'express-rate-limit';

// Middlewares pequenos usados por várias rotas.

// As respostas têm dados pessoais: não devem ficar guardadas em caches.
export function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

// Rejeita pedidos que não enviem JSON (415 = tipo de conteúdo não suportado).
export function requireJson(req, res, next) {
  if (!req.is('application/json')) return res.status(415).json({ error: 'Usa Content-Type: application/json.' });
  next();
}

// As fotografias chegam como formulário multipart (campo photo).
export function requireMultipart(req, res, next) {
  if (!req.is('multipart/form-data')) return res.status(415).json({ error: 'Envia a fotografia como multipart/form-data.' });
  next();
}

// Limita o número de pedidos por janela de 15 minutos, para travar abusos.
// Por defeito conta por endereço IP; com perUser conta por conta autenticada.
export function limitRequests(limit, message, perUser = false) {
  return rateLimit({
    windowMs: 15 * 60 * 1000, limit,
    standardHeaders: 'draft-8', legacyHeaders: false,
    ...(perUser && { keyGenerator: req => req.auth.user._id.toString() }),
    message: { error: message }
  });
}
