import type { IncomingMessage, ServerResponse } from 'node:http';
import { readConfig, type ServerConfig } from '../mail/config.js';
import { handleCrmRequest } from '../crm/handlers.js';
import { handleMailRequest } from '../mail/handlers.js';
import { reportServerError } from './error-log.js';
import { HttpError, readJsonBody } from './body.js';
import { readHttpConfig, type HttpConfig } from './config.js';
import { NO_STORE, SECURITY_HEADERS } from './headers.js';
import { createRateLimiter, type RateLimiter } from './rate-limit.js';
import { serveStatic } from './static.js';
import { createAccessGate, type AccessGate } from '../security/access-gate.js';
import { apiRequestProblem, clientIp } from '../security/request-guard.js';
import { CLEAR_COOKIE, handleAuthRequest, readSessionToken } from '../auth/handlers.js';
import type { AuthService } from '../auth/service.js';

export interface AppOptions {
  readonly http?: HttpConfig;
  readonly mail?: ServerConfig;
  /** `false` = só a API (usado pelo `npm run dev`, onde o Vite serve o site). */
  readonly serveSite?: boolean;
  readonly version?: string;
  readonly limiter?: RateLimiter;
  /** Registro de cada pedido (sem corpo, sem query string, sem cabeçalhos). */
  readonly log?: (entry: RequestLog) => void;
  /** Eventos de segurança (código errado, bloqueio, pedido de outro site). Nunca inclui segredos. */
  readonly securityLog?: (event: SecurityEvent) => void;
  readonly accessGate?: AccessGate;
  /**
   * Login da equipe (PLT-05). Com ele, a API de e-mail e de CRM exige sessão e o código de acesso
   * passa a servir só para criar o primeiro administrador. Sem ele, vale o código de acesso.
   */
  readonly auth?: AuthService | null;
  /** Tempo máximo da sessão, para o cookie (segundos). Padrão: 7 dias. */
  readonly sessionMaxSeconds?: number;
}

export interface SecurityEvent {
  readonly event: string;
  readonly ip: string;
  readonly path: string;
}

export interface RequestLog {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  readonly ms: number;
}

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', NO_STORE);
  res.end(JSON.stringify(body));
}

function errorBody(code: string, message: string) {
  return { ok: false, error: { code, message } };
}

/**
 * Aplicação HTTP do servidor próprio: site, API de e-mail e verificação de saúde.
 * Usa só o `node:http`, sem framework, e chama o mesmo núcleo (`handleMailRequest`) da Vercel.
 */
export function createRequestHandler(options: AppOptions = {}): Handler {
  const http = options.http ?? readHttpConfig();
  const mail = options.mail ?? readConfig();
  const serveSite = options.serveSite ?? true;
  const limiter = options.limiter ?? createRateLimiter(http.rateLimitPerMinute);
  const gate =
    options.accessGate ?? createAccessGate({ accessCode: mail.accessCode, required: mail.requireAccessCode });
  const security = (event: string, ip: string, path: string) => options.securityLog?.({ event, ip, path });
  const startedAt = Date.now();

  async function route(req: IncomingMessage, res: ServerResponse, pathname: string) {
    const method = req.method ?? 'GET';

    if (pathname === '/api/health') {
      if (method !== 'GET' && method !== 'HEAD') return json(res, 405, errorBody('BAD_REQUEST', 'Use GET.'));
      return json(res, 200, {
        status: 'ok',
        version: options.version ?? 'dev',
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      });
    }

    if (pathname.startsWith('/api/auth/')) {
      const ip = clientIp(req, http.trustProxy);
      const op = pathname.slice('/api/auth/'.length);
      if (!options.auth) {
        if (op === 'status' && method === 'GET')
          return json(res, 200, { ok: true, data: { mode: 'codigo' } });
        return json(res, 404, errorBody('NOT_FOUND', 'Login da equipe não está ligado neste servidor.'));
      }
      const wait = limiter.hit(ip);
      if (wait > 0) {
        res.setHeader('Retry-After', String(wait));
        return json(
          res,
          429,
          errorBody('RATE_LIMITED', 'Muitos pedidos. Aguarde um minuto e tente de novo.'),
        );
      }
      const problem = apiRequestProblem(method, req.headers);
      if (problem) {
        security('pedido_recusado', ip, pathname);
        return json(res, problem.status, errorBody(problem.code, problem.message));
      }
      const body = method === 'POST' ? await readJsonBody(req, 64 * 1024) : undefined;
      const result = await handleAuthRequest(options.auth, {
        op,
        method,
        body,
        token: readSessionToken(req),
        ip,
        setupCode: mail.accessCode,
        sessionMaxSeconds: options.sessionMaxSeconds ?? 7 * 24 * 3600,
      });
      if (result.cookie) res.setHeader('Set-Cookie', result.cookie);
      if (result.retryAfter) res.setHeader('Retry-After', String(result.retryAfter));
      if (result.status === 401 || result.status === 429)
        security(`login_${op}_${result.status}`, ip, pathname);
      return json(res, result.status, result.body);
    }

    const area = pathname.startsWith('/api/mail/') ? 'mail' : pathname.startsWith('/api/crm/') ? 'crm' : null;
    if (area) {
      const ip = clientIp(req, http.trustProxy);
      const wait = limiter.hit(ip);
      if (wait > 0) {
        res.setHeader('Retry-After', String(wait));
        return json(
          res,
          429,
          errorBody('RATE_LIMITED', 'Muitos pedidos. Aguarde um minuto e tente de novo.'),
        );
      }
      const problem = apiRequestProblem(method, req.headers);
      if (problem) {
        security('pedido_recusado', ip, pathname);
        return json(res, problem.status, errorBody(problem.code, problem.message));
      }
      const header = req.headers['x-access-code'];
      const code = Array.isArray(header) ? header[0] : header;
      let config = mail;
      if (options.auth) {
        // Login da equipe: vale a sessão (cookie), não o código de acesso.
        const user = await options.auth.session(readSessionToken(req));
        if (!user) {
          req.resume();
          res.setHeader('Set-Cookie', CLEAR_COOKIE);
          return json(res, 401, errorBody('LOGIN_REQUIRED', 'Sua sessão terminou. Entre de novo.'));
        }
        if (user.trocarSenha) {
          req.resume();
          return json(res, 403, errorBody('TROCAR_SENHA', 'Crie a sua senha antes de continuar.'));
        }
        config = { ...mail, accessCode: null, requireAccessCode: false };
      } else if (method === 'POST') {
        const decision = gate.check(ip, code);
        if (!decision.ok) {
          security(decision.event, ip, pathname);
          if (decision.retryAfter) res.setHeader('Retry-After', String(decision.retryAfter));
          req.resume();
          return json(res, decision.status, errorBody(decision.code, decision.message));
        }
      }
      const op = pathname.slice(`/api/${area}/`.length);
      const body = method === 'POST' ? await readJsonBody(req, http.maxBodyBytes) : undefined;
      const result =
        area === 'mail'
          ? await handleMailRequest(op, method, body, code, config)
          : await handleCrmRequest(op, method, body, code, config);
      return json(res, result.status, result.body);
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return json(res, 404, errorBody('NOT_FOUND', 'Rota da API não encontrada.'));
    }

    if (!serveSite) return json(res, 404, errorBody('NOT_FOUND', 'Não encontrado.'));
    if (method !== 'GET' && method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return json(res, 405, errorBody('BAD_REQUEST', 'Método não permitido.'));
    }
    return serveStatic(req, res, http.staticDir, pathname);
  }

  return async (req, res) => {
    const started = Date.now();
    let pathname = '/';
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      pathname = '/';
    }
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    try {
      await route(req, res, pathname);
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
      } else if (error instanceof HttpError) {
        json(res, error.status, errorBody(error.code, error.message));
      } else {
        // Nunca devolve detalhes internos: só um código que leva ao registro do erro.
        const ref = reportServerError(`${req.method ?? ''} ${pathname}`, error, 'INTERNAL');
        json(res, 500, { ok: false, error: { code: 'INTERNAL', message: 'Erro interno do servidor.', ref } });
      }
    } finally {
      options.log?.({
        method: req.method ?? '',
        path: pathname,
        status: res.statusCode,
        ms: Date.now() - started,
      });
    }
  };
}
