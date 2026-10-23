/**
 * ImobiBrasil.
 *
 * - **API completa** (adicional pago do ImobiBrasil): `POST api1…/v1/app/account/login` com
 *   `{ login, password, manterLogin: true, origin: "API" }` (login e senha do acesso administrador
 *   do CRM) devolve um token. As rotas ficam no servidor da conta do cliente, que pode ser o 1
 *   (`https://api1.imobibrasil.app/v1/app/`) ou o 2 (`https://api2.imobibrasil.app/v1/app/`), e
 *   recebem o token no cabeçalho `X-Authorization: Bearer <token>`. Documentação: seu-dominio/api/v1/doc/.
 * - **XML dos portais** para buscar imóveis e **API de Integração de Leads** para cadastrar o
 *   remetente como lead (continuam valendo, com ou sem a API completa).
 *
 * Limite do ImobiBrasil: 20 pedidos por minuto; se for ultrapassado com folga, o token é bloqueado
 * e só o suporte reativa. Por isso o app conta os pedidos de cada token e para antes do limite.
 */
import { createHash } from 'node:crypto';
import { jwtExpiry } from '../../../src/shared/jwt.js';
import { ENDPOINTS } from '../endpoints.js';
import { CrmError } from '../errors.js';
import { ensureOk, parseJson, type HttpClient, type HttpResponse } from '../http.js';
import { plural, type ConnectorContext, type CrmConnector } from '../types.js';
import { feedConnector, loadFeed } from './feed.js';

const NAME = 'ImobiBrasil';
/** Abaixo dos 20/minuto do ImobiBrasil, com folga para outro sistema que use o mesmo token. */
export const IMOBIBRASIL_MAX_PER_MINUTE = 18;

/* ---------------- token ---------------- */

/** Procura o token na resposta do login (o nome do campo pode variar entre versões da API). */
export function tokenFromLogin(body: unknown): string | null {
  if (typeof body === 'string') return body.trim() || null;
  if (!body || typeof body !== 'object') return null;
  const o = body as Record<string, unknown>;
  for (const key of ['token', 'accessToken', 'access_token', 'jwt', 'bearer', 'authorization']) {
    const v = o[key];
    if (typeof v === 'string' && v.trim()) return v.trim().replace(/^Bearer\s+/i, '');
  }
  for (const key of ['data', 'result', 'retorno', 'response', 'user', 'usuario', 'account']) {
    const found = tokenFromLogin(o[key]);
    if (found) return found;
  }
  return null;
}

/** Mensagem de erro que a API devolve (em português, normalmente). */
function apiMessage(res: HttpResponse): string {
  try {
    const body = JSON.parse(res.text()) as Record<string, unknown>;
    for (const key of ['message', 'mensagem', 'msg', 'error', 'erro', 'detail']) {
      const v = body[key];
      if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 200);
      if (Array.isArray(v) && typeof v[0] === 'string') return v[0].slice(0, 200);
    }
  } catch {
    /* sem JSON */
  }
  return '';
}

/** Validade do token, quando ele é um JWT (só para avisar; quem decide é o ImobiBrasil). */
export const tokenExpiry = jwtExpiry;

/** Login no ImobiBrasil: devolve o token. A senha não é guardada nem registrada. */
export async function imobibrasilLogin(http: HttpClient, login: string, password: string) {
  const res = await http(ENDPOINTS.imobibrasilLogin, {
    method: 'POST',
    fixedHost: true,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ login, password, manterLogin: true, origin: 'API' }),
  });
  if (res.status === 429)
    throw new CrmError(
      'RATE_LIMITED',
      'O ImobiBrasil pediu para esperar (muitas tentativas). Tente em 1 minuto.',
    );
  if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 422) {
    const detail = apiMessage(res);
    throw new CrmError(
      'AUTH_FAILED',
      `O ImobiBrasil recusou o login${detail ? `: ${detail}` : ''}. Use o login e a senha do acesso administrador do CRM.`,
    );
  }
  const token = tokenFromLogin(parseJson(ensureOk(res, NAME), NAME));
  if (!token || token.length > 4000 || /\s/.test(token))
    throw new CrmError('BAD_RESPONSE', 'O ImobiBrasil aceitou o login, mas não devolveu um token.');
  return { token, expiresAt: tokenExpiry(token) };
}

/* ---------------- pedidos à API (servidor 1 ou 2) ---------------- */

export type ImobibrasilServer = '1' | '2';

/**
 * Servidor escolhido na tela. Só "1" ou "2": o endereço nunca vem do usuário (sem SSRF).
 * Sem escolha, vale o servidor 2 (o da documentação do ImobiBrasil).
 */
export function imobibrasilServer(ctx: ConnectorContext): ImobibrasilServer {
  const v = ctx.settings.apiServer?.trim() || '2';
  if (v !== '1' && v !== '2')
    throw new CrmError('BAD_REQUEST', 'Servidor do ImobiBrasil inválido: escolha 1 ou 2.');
  return v;
}

export const imobibrasilBase = (server: ImobibrasilServer) =>
  server === '1' ? ENDPOINTS.imobibrasilApi1 : ENDPOINTS.imobibrasilApi2;

/** Pedidos do último minuto por token (pelo resumo do token, nunca o token em si). */
const recent = new Map<string, number[]>();

function countRequest(token: string, now = Date.now()) {
  const key = createHash('sha256').update(token).digest('hex').slice(0, 24);
  const list = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= IMOBIBRASIL_MAX_PER_MINUTE)
    throw new CrmError(
      'RATE_LIMITED',
      'Pausa de segurança: o ImobiBrasil aceita 20 pedidos por minuto e bloqueia o token acima disso. Tente em 1 minuto.',
    );
  list.push(now);
  if (recent.size > 5000) recent.clear();
  recent.set(key, list);
}

export function resetImobibrasilCounters() {
  recent.clear();
}

export interface ApiRequest {
  readonly method?: 'GET' | 'POST';
  readonly query?: Record<string, string | number | undefined>;
  readonly body?: unknown;
}

/** Pedido autenticado a `https://api{1|2}.imobibrasil.app/v1/app/<rota>`, conforme o servidor da conta. */
export async function imobibrasilApi(ctx: ConnectorContext, route: string, req: ApiRequest = {}) {
  const token = ctx.secrets.apiToken?.trim();
  if (!token) throw new CrmError('NOT_SUPPORTED', 'Gere o token da API do ImobiBrasil nas configurações.');
  if (!/^[\w\-/.]*$/.test(route)) throw new CrmError('BAD_REQUEST', 'Rota inválida.');
  const url = new URL(route.replace(/^\/+/, ''), imobibrasilBase(imobibrasilServer(ctx)));
  for (const [k, v] of Object.entries(req.query ?? {}))
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  countRequest(token);
  const res = await ctx.http(url.toString(), {
    method: req.method ?? 'GET',
    fixedHost: true,
    headers: {
      Accept: 'application/json',
      'X-Authorization': `Bearer ${token}`,
      ...(req.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: req.body === undefined ? undefined : JSON.stringify(req.body),
  });
  if (res.status === 401 || res.status === 403)
    throw new CrmError(
      'AUTH_FAILED',
      `O servidor ${imobibrasilServer(ctx)} do ImobiBrasil recusou o token. Confira se a sua conta é desse servidor (troque para o outro em “Servidor da sua conta”) ou gere um token novo.`,
    );
  return res;
}

/** Confere se o ImobiBrasil aceita o token. */
async function checkToken(ctx: ConnectorContext): Promise<string> {
  const token = ctx.secrets.apiToken!.trim();
  const exp = tokenExpiry(token);
  if (exp !== null && exp <= Date.now())
    throw new CrmError(
      'AUTH_FAILED',
      'O token da API do ImobiBrasil venceu. Gere um novo nas configurações.',
    );
  const res = await imobibrasilApi(ctx, '');
  if (res.status === 429)
    throw new CrmError(
      'RATE_LIMITED',
      'O ImobiBrasil pediu para esperar (muitos pedidos). Tente em 1 minuto.',
    );
  const until = exp
    ? ` (vale até ${new Date(exp).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })})`
    : '';
  return `Token da API aceito no servidor ${imobibrasilServer(ctx)}${until}`;
}

/* ---------------- conector ---------------- */

export const imobibrasilConnector: CrmConnector = {
  async test(ctx) {
    const hasToken = !!ctx.secrets.apiToken?.trim();
    const hasFeed = !!ctx.settings.feedUrl?.trim();
    if (!hasToken && !hasFeed)
      throw new CrmError('BAD_REQUEST', 'Gere o token da API ou informe o link do XML de imóveis.');
    const parts: string[] = [];
    if (hasToken) parts.push(await checkToken(ctx));
    if (hasFeed) {
      const list = await loadFeed(ctx);
      parts.push(
        list.length ? `${plural(list.length, 'imóvel', 'imóveis')} no XML` : 'XML sem imóveis ativos',
      );
    }
    return { message: `${parts.join(' · ')}.` };
  },

  async searchProperties(ctx, query) {
    if (!ctx.settings.feedUrl?.trim())
      throw new CrmError(
        'NOT_SUPPORTED',
        'Para buscar imóveis, informe o link do XML de imóveis do ImobiBrasil (a busca pela API completa entra numa próxima versão).',
      );
    return feedConnector.searchProperties!(ctx, query);
  },

  async sendLead(ctx, lead) {
    const token = ctx.secrets.leadToken?.trim();
    const website = ctx.settings.leadWebsite?.trim();
    const origem = ctx.settings.leadOrigem?.trim();
    if (!token || !website || !origem) {
      throw new CrmError(
        'NOT_SUPPORTED',
        'Para cadastrar leads, preencha nas opções avançadas o token da API de leads, o site e o código de origem (fornecidos pelo ImobiBrasil).',
      );
    }
    const res = await ctx.http(ENDPOINTS.imobibrasilLeads, {
      method: 'POST',
      fixedHost: true,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', token },
      body: JSON.stringify({
        nome: lead.name,
        email: lead.email,
        telefone: lead.phone ?? '',
        mensagem: lead.message,
        links: [],
        referencia: lead.propertyCode ?? '',
        captacao: 'E-mail',
        origem,
        website,
      }),
    });
    // O ImobiBrasil responde 400 com a lista de erros em português; mostramos o primeiro.
    if (res.status === 400) {
      const body = parseJson(res, ctx.name) as { errors?: unknown };
      const first = Array.isArray(body.errors) ? String(body.errors[0] ?? '') : '';
      if (/token/i.test(first))
        throw new CrmError('AUTH_FAILED', 'O ImobiBrasil recusou o token da API de leads.');
      throw new CrmError(
        'BAD_RESPONSE',
        `O ImobiBrasil recusou o lead: ${first.slice(0, 200) || 'dados inválidos'}.`,
      );
    }
    const body = parseJson(ensureOk(res, ctx.name), ctx.name) as { status?: unknown };
    if (body.status !== true)
      throw new CrmError('BAD_RESPONSE', 'O ImobiBrasil não confirmou o cadastro do lead.');
    return { message: 'Lead cadastrado no ImobiBrasil.' };
  },
};
