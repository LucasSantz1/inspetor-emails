import type { IncomingHttpHeaders } from 'node:http';
import { readConfig } from '../mail/config.js';
import { createAccessGate } from './access-gate.js';
import { apiRequestProblem, clientIp } from './request-guard.js';

/**
 * Mesmas defesas do servidor próprio para as funções da Vercel: só JSON, sem pedidos de outro
 * site e bloqueio por tentativas erradas do código. Na Vercel cada instância tem a própria
 * memória, então o bloqueio vale por instância — o limite de verdade vem do firewall da Vercel.
 */
const config = readConfig();
const gate = createAccessGate({ accessCode: config.accessCode, required: config.requireAccessCode });

export interface EntryCheck {
  readonly status: number;
  readonly body: { ok: false; error: { code: string; message: string } };
  readonly retryAfter?: number;
}

export function checkVercelRequest(
  method: string,
  headers: IncomingHttpHeaders,
  remoteAddress: string | undefined,
): EntryCheck | null {
  const problem = apiRequestProblem(method, headers);
  if (problem)
    return {
      status: problem.status,
      body: { ok: false, error: { code: problem.code, message: problem.message } },
    };
  if (method !== 'POST') return null;
  // A Vercel coloca o IP real no último item de X-Forwarded-For.
  const ip = clientIp({ headers, socket: { remoteAddress } } as never, true);
  const code = headers['x-access-code'];
  const decision = gate.check(ip, Array.isArray(code) ? code[0] : code);
  if (decision.ok) return null;
  console.warn(JSON.stringify({ tipo: 'seguranca', event: decision.event, ip }));
  return {
    status: decision.status,
    body: { ok: false, error: { code: decision.code, message: decision.message } },
    retryAfter: decision.retryAfter,
  };
}
