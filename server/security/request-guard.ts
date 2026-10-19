import { isIP } from 'node:net';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';

/**
 * Defesas na entrada da API, antes de ler o corpo:
 *
 * - **Só JSON:** `Content-Type: application/json` obriga o navegador a fazer a checagem prévia
 *   (CORS preflight) em pedidos vindos de outros sites. Sem isso, uma página maliciosa poderia
 *   mandar um `POST` "simples" (text/plain) para o servidor — o que importa sobretudo no
 *   `npm run dev`, onde pode não haver código de acesso.
 * - **Origem:** recusa pedidos que o próprio navegador marca como vindos de outro site
 *   (`Sec-Fetch-Site: cross-site`) ou com `Origin` diferente do endereço do servidor.
 *
 * OWASP Top 10:2025 A01 (controle de acesso) · ASVS 5.0 V3/V4.
 */
export function apiRequestProblem(
  method: string,
  headers: IncomingHttpHeaders,
): { status: number; code: string; message: string } | null {
  if (method !== 'POST') return null;
  const type = String(headers['content-type'] ?? '')
    .split(';')[0]!
    .trim()
    .toLowerCase();
  if (type !== 'application/json') {
    return {
      status: 415,
      code: 'BAD_REQUEST',
      message: 'Envie o pedido como JSON (Content-Type: application/json).',
    };
  }
  const fetchSite = String(headers['sec-fetch-site'] ?? '').toLowerCase();
  if (fetchSite === 'cross-site') {
    return { status: 403, code: 'ACCESS_DENIED', message: 'Pedido de outro site recusado.' };
  }
  const origin = headers.origin;
  const host = headers['x-forwarded-host'] ?? headers.host;
  if (origin && host && origin !== 'null') {
    try {
      if (new URL(origin).host.toLowerCase() !== String(host).split(',')[0]!.trim().toLowerCase()) {
        return { status: 403, code: 'ACCESS_DENIED', message: 'Pedido de outro site recusado.' };
      }
    } catch {
      return { status: 403, code: 'ACCESS_DENIED', message: 'Origem do pedido inválida.' };
    }
  } else if (origin === 'null') {
    return { status: 403, code: 'ACCESS_DENIED', message: 'Origem do pedido inválida.' };
  }
  return null;
}

/**
 * IP do cliente. Atrás de um proxy confiável (Caddy), usa o ÚLTIMO endereço de
 * `X-Forwarded-For` — o que o nosso proxy acrescentou. O primeiro pode ser inventado pelo
 * próprio cliente para escapar do limite de pedidos e do bloqueio por tentativas.
 */
export function clientIp(req: Pick<IncomingMessage, 'headers' | 'socket'>, trustProxy: boolean): string {
  if (trustProxy) {
    const header = req.headers['x-forwarded-for'];
    const list = (Array.isArray(header) ? header.join(',') : (header ?? ''))
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const last = list.at(-1);
    if (last && isIP(last)) return last;
  }
  return req.socket.remoteAddress ?? 'desconhecido';
}
