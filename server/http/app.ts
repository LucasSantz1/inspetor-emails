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
import type { AttemptStore } from '../security/attempts.js';
import { apiRequestProblem, clientIp } from '../security/request-guard.js';
import { CLEAR_COOKIE, handleAuthRequest, LARGE_BODY_OPS, readSessionToken } from '../auth/handlers.js';
import { AuthError, type AuthService, type SessionUser } from '../auth/service.js';
import { createMailAccounts } from '../auth/mail-accounts.js';
import { createCrmIntegrations } from '../auth/crm-integrations.js';
import { createMailWatcher, type MailWatcher } from '../mail/watch.js';
import { handleEvents } from './events.js';
import { createMemoryTeamBus, type TeamBus } from '../team/bus.js';
import { createSharedInboxes, replyConversationKey } from '../team/shared-inboxes.js';
import { createCompanySettings } from '../team/company-settings.js';
import type { CrmConnection } from '../../src/shared/crm-api.js';
import { MENSAGEM_SEM_PERMISSAO, PERMISSAO_DA_ROTA, pode } from '../../src/shared/permissions.js';

export interface AppOptions {
  readonly http?: HttpConfig;
  readonly mail?: ServerConfig;
  /** `false` = só a API (usado pelo `npm run dev`, onde o Vite serve o site). */
  readonly serveSite?: boolean;
  readonly version?: string;
  readonly limiter?: RateLimiter;
  /** Contador de tentativas compartilhado (SEC-09). Padrão: memória desta réplica. */
  readonly attempts?: AttemptStore;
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
  /**
   * Sem login da equipe: por quê (a tela de configurações explica como ligar). Padrão: sem banco.
   * O detalhe nunca leva a senha do banco.
   */
  readonly loginOff?: { readonly motivo: 'sem-banco' | 'banco-indisponivel'; readonly detalhe?: string };
  /** Tempo máximo da sessão, para o cookie (segundos). Padrão: 7 dias. */
  readonly sessionMaxSeconds?: number;
  /** Vigia de e-mail novo (PLT-09). Padrão: um por servidor, criado com o login da equipe. */
  readonly watcher?: MailWatcher;
  /**
   * Avisos da equipe (caixa compartilhada, notas, tema). Com várias réplicas, use o do PostgreSQL
   * (`createPgTeamBus`). Padrão: memória desta réplica.
   */
  readonly bus?: TeamBus;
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
/**
 * Trilha de auditoria das ações de e-mail e CRM (PLT-07): quem viu e fez o quê. Só metadados:
 * quantidades, pasta e provedor; nunca assunto, texto, endereços ou anexos.
 */
async function auditApi(
  auth: AuthService,
  user: SessionUser,
  route: string,
  body: unknown,
  response: unknown,
  ip: string,
  caixa: string | null = null,
) {
  const b = (body ?? {}) as Record<string, unknown>;
  const data = ((response as { data?: unknown })?.data ?? {}) as Record<string, unknown>;
  const count = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  const pasta = typeof b.mailbox === 'string' ? b.mailbox.slice(0, 200) : undefined;
  const provedor = (b.connection as { provider?: unknown } | undefined)?.provider;
  // Ações na caixa da equipe levam o id da caixa na trilha (quem leu ou respondeu o contato@).
  const naCaixa = caixa ? { caixa } : {};
  switch (route) {
    case 'mail/fetch':
      return auth.record(user, 'email.aberto', {
        detalhes: { pasta, mensagens: count(data.messages), ...naCaixa },
        ip,
      });
    case 'mail/send': {
      const m = (b.message ?? {}) as Record<string, unknown>;
      return auth.record(user, 'email.enviado', {
        detalhes: {
          destinatarios: count(m.to) + count(m.cc) + count(m.bcc),
          anexos: count(m.attachments),
          ...naCaixa,
        },
        ip,
      });
    }
    case 'mail/action':
      return auth.record(user, 'email.organizado', {
        detalhes: { acao: b.action, pasta, mensagens: count(b.uids), ...naCaixa },
        ip,
      });
    case 'mail/folder':
      // Só o que foi feito; o nome da pasta pode trazer nome de cliente e não vai para a trilha.
      return auth.record(user, 'email.pasta', {
        detalhes: { acao: (b.folder as { do?: unknown } | undefined)?.do },
        ip,
      });
    case 'crm/contacts':
      return auth.record(user, 'crm.cliente_consultado', {
        detalhes: { provedor, encontrados: count(data.contacts) },
        ip,
      });
    case 'crm/lead':
      return auth.record(user, 'crm.cliente_cadastrado', { detalhes: { provedor }, ip });
    case 'crm/imobibrasil-token':
      return auth.record(user, 'crm.token_gerado', { detalhes: { provedor: 'imobibrasil' }, ip });
  }
}

export function createRequestHandler(options: AppOptions = {}): Handler {
  const http = options.http ?? readHttpConfig();
  const mail = options.mail ?? readConfig();
  const serveSite = options.serveSite ?? true;
  const limiter =
    options.limiter ??
    createRateLimiter(http.rateLimitPerMinute, undefined, undefined, options.attempts ?? undefined);
  const gate =
    options.accessGate ??
    createAccessGate({
      accessCode: mail.accessCode,
      required: mail.requireAccessCode,
      ...(options.attempts ? { store: options.attempts } : {}),
    });
  const security = (event: string, ip: string, path: string) => options.securityLog?.({ event, ip, path });
  const contas = options.auth ? createMailAccounts(options.auth) : undefined;
  const integracoes = options.auth ? createCrmIntegrations(options.auth) : undefined;
  const bus = options.auth ? (options.bus ?? createMemoryTeamBus()) : undefined;
  const caixas = options.auth && bus ? createSharedInboxes(options.auth, bus) : undefined;
  const empresa = options.auth && bus ? createCompanySettings(options.auth, bus) : undefined;
  const watcher = options.auth
    ? (options.watcher ??
      createMailWatcher(mail, { onError: () => undefined /* reconexão já avisa a tela */ }))
    : undefined;
  const startedAt = Date.now();

  async function route(req: IncomingMessage, res: ServerResponse, pathname: string) {
    const method = req.method ?? 'GET';

    if (pathname === '/api/health') {
      if (method !== 'GET' && method !== 'HEAD') return json(res, 405, errorBody('BAD_REQUEST', 'Use GET.'));
      return json(res, 200, {
        status: 'ok',
        version: options.version ?? 'dev',
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        tentativas: options.attempts?.kind ?? 'memoria',
        // Login da equipe (Equipe, Trilha de auditoria): ligado só com o banco.
        login: options.auth ? 'ligado' : (options.loginOff?.motivo ?? 'sem-banco'),
      });
    }

    if (pathname === '/api/eventos') {
      // PLT-09: e-mail novo na hora. Sem login da equipe, a tela segue sincronizando sozinha.
      if (!options.auth || !contas || !watcher)
        return json(res, 404, errorBody('NOT_FOUND', 'Canal de eventos só com o login da equipe.'));
      const ip = clientIp(req, http.trustProxy);
      const wait = await limiter.hit(ip);
      if (wait > 0) {
        res.setHeader('Retry-After', String(wait));
        return json(
          res,
          429,
          errorBody('RATE_LIMITED', 'Muitos pedidos. Aguarde um minuto e tente de novo.'),
        );
      }
      return handleEvents(req, res, {
        auth: options.auth,
        contas,
        watcher,
        token: readSessionToken(req),
        ...(caixas && bus ? { caixas, bus } : {}),
      });
    }

    if (pathname.startsWith('/api/auth/')) {
      const ip = clientIp(req, http.trustProxy);
      const op = pathname.slice('/api/auth/'.length);
      if (!options.auth) {
        if (op === 'status' && method === 'GET')
          return json(res, 200, {
            ok: true,
            data: {
              mode: 'codigo',
              motivo: options.loginOff?.motivo ?? 'sem-banco',
              ...(options.loginOff?.detalhe ? { detalhe: options.loginOff.detalhe } : {}),
            },
          });
        return json(res, 404, errorBody('NOT_FOUND', 'Login da equipe não está ligado neste servidor.'));
      }
      const wait = await limiter.hit(ip);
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
      const body = method === 'POST' ? await readJsonBody(req, LARGE_BODY_OPS[op] ?? 64 * 1024) : undefined;
      const result = await handleAuthRequest(options.auth, {
        op,
        method,
        body,
        token: readSessionToken(req),
        ip,
        setupCode: mail.accessCode,
        sessionMaxSeconds: options.sessionMaxSeconds ?? 7 * 24 * 3600,
        contas,
        integracoes,
        caixas,
        empresa,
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
      const wait = await limiter.hit(ip);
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
      const op = pathname.slice(`/api/${area}/`.length);
      let config = mail;
      let user: SessionUser | null = null;
      if (options.auth) {
        // Login da equipe: vale a sessão (cookie), não o código de acesso.
        user = await options.auth.session(readSessionToken(req));
        if (!user) {
          req.resume();
          res.setHeader('Set-Cookie', CLEAR_COOKIE);
          return json(res, 401, errorBody('LOGIN_REQUIRED', 'Sua sessão terminou. Entre de novo.'));
        }
        if (user.trocarSenha) {
          req.resume();
          return json(res, 403, errorBody('TROCAR_SENHA', 'Crie a sua senha antes de continuar.'));
        }
        // PLT-07: o cargo decide o que cada pessoa pode fazer, aqui no servidor.
        const permissao = PERMISSAO_DA_ROTA[`${area}/${op}`];
        if (permissao && !pode(user.cargo, permissao)) {
          req.resume();
          await options.auth.record(user, 'acesso.negado', { detalhes: { rota: `${area}/${op}` }, ip });
          return json(res, 403, errorBody('PROIBIDO', MENSAGEM_SEM_PERMISSAO[permissao]));
        }
        config = { ...mail, accessCode: null, requireAccessCode: false };
      } else if (method === 'POST') {
        const decision = await gate.check(ip, code);
        if (!decision.ok) {
          security(decision.event, ip, pathname);
          if (decision.retryAfter) res.setHeader('Retry-After', String(decision.retryAfter));
          req.resume();
          return json(res, decision.status, errorBody(decision.code, decision.message));
        }
      }
      let body = method === 'POST' ? await readJsonBody(req, http.maxBodyBytes) : undefined;
      let sharedInbox: string | null = null;
      if (area === 'mail' && user && contas) {
        // PLT-08: conta guardada no servidor. A conexão inteira (servidor, usuário e senha) vem do
        // cofre; do pedido só se aproveita o id. Ninguém aponta a senha guardada para outro lugar.
        const account = (
          body as { account?: { contaServidor?: unknown; caixaServidor?: unknown } } | undefined
        )?.account;
        const ref = account?.contaServidor;
        const shared = account?.caixaServidor;
        try {
          if (typeof ref === 'string')
            body = { ...(body as object), account: await contas.connection(user, ref) };
          else if (typeof shared === 'string' && caixas) {
            // PRD-02: caixa da equipe. Só quem participa; a conexão vem do servidor, como acima.
            if (op === 'folder' && !pode(user.cargo, 'caixas.gerir'))
              return json(
                res,
                403,
                errorBody(
                  'PROIBIDO',
                  'Pastas da caixa da equipe só o administrador ou o gestor criam e apagam.',
                ),
              );
            body = { ...(body as object), account: await caixas.connection(user, shared) };
            sharedInbox = shared;
          }
        } catch (e) {
          if (e instanceof AuthError) return json(res, 404, errorBody('NOT_FOUND', e.message));
          throw e;
        }
      }
      let companyIntegration: string | null = null;
      if (area === 'crm' && user && integracoes) {
        // INT-05: CRM da empresa. As chaves vêm do servidor; do pedido só o id (e, no teste do
        // administrador, os campos do formulário).
        const connection = (body as { connection?: CrmConnection } | undefined)?.connection;
        if (connection?.integracaoServidor) {
          companyIntegration = connection.integracaoServidor;
          try {
            body = { ...(body as object), connection: await integracoes.connection(user, connection) };
          } catch (e) {
            if (e instanceof AuthError)
              return json(
                res,
                e.code === 'PROIBIDO' ? 403 : 404,
                errorBody(e.code === 'PROIBIDO' ? 'PROIBIDO' : 'NOT_FOUND', e.message),
              );
            throw e;
          }
        }
      }
      const result =
        area === 'mail'
          ? await handleMailRequest(op, method, body, code, config)
          : await handleCrmRequest(op, method, body, code, config);
      let responseBody: unknown = result.body;
      const renewed = (result.body as { renovado?: { apiToken: string; apiTokenExp: string } }).renovado;
      if (renewed && companyIntegration && user && integracoes) {
        // CRM da empresa: o token renovado fica no servidor e não vai para o navegador.
        await integracoes.storeRenewedToken(user, companyIntegration, renewed, ip).catch(() => {});
        const { renovado: _r, ...rest } = result.body as Record<string, unknown>;
        responseBody = rest;
      }
      if (user && options.auth && result.status === 200)
        await auditApi(options.auth, user, `${area}/${op}`, body, result.body, ip, sharedInbox).catch(
          () => {},
        );
      if (sharedInbox && caixas && user && op === 'send' && result.status === 200) {
        // Resposta saiu pela caixa da equipe: a conversa fica "respondida por" esta pessoa, e quem
        // abrir a mesma conversa vê o aviso antes de responder de novo.
        const m = (body as { message?: { inReplyTo?: string; references?: string[] } }).message ?? {};
        const chave = replyConversationKey({
          inReplyTo: m.inReplyTo ?? null,
          references: m.references ?? null,
        });
        if (chave) await caixas.recordReply(user, sharedInbox, chave).catch(() => {});
      }
      return json(res, result.status, responseBody);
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
    let pathname: string;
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
