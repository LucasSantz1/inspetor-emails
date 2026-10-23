import { checkVercelRequest } from '../../server/security/vercel-entry.js';
import type { VercelRequest, VercelResponse } from '../_types.js';
import { handleMailRequest } from '../../server/mail/handlers.js';

/** Função da Vercel: POST /api/mail/<operação>. Toda a lógica fica em server/mail. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  const blocked = await checkVercelRequest(req.method ?? 'GET', req.headers, req.socket?.remoteAddress);
  if (blocked) {
    if (blocked.retryAfter) res.setHeader('Retry-After', String(blocked.retryAfter));
    res.status(blocked.status).json(blocked.body);
    return;
  }
  const op = String(req.query.op ?? '');
  const accessCode = req.headers['x-access-code'];
  const result = await handleMailRequest(
    op,
    req.method ?? 'GET',
    req.body,
    Array.isArray(accessCode) ? accessCode[0] : accessCode,
  );
  res.setHeader('Cache-Control', 'no-store');
  res.status(result.status).json(result.body);
}
