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
import type { CrmProperty, LeadInput, PropertyPurpose } from '../../../src/shared/crm-providers.js';
import { TtlCache } from '../cache.js';
import { ensureOk, parseJson, type HttpClient, type HttpResponse } from '../http.js';
import {
  compact,
  fallbackTitle,
  fillPropertyUrl,
  filterProperties,
  fold,
  looksLikeCode,
  pickFirst,
  safeHttpUrl,
  shortDescription,
  toNumber,
  toText,
  type ParsedPropertyQuery,
} from '../normalize.js';
import { plural, type ConnectorContext, type CrmConnector, type PropertyResult } from '../types.js';
import { feedConnector, loadFeed } from './feed.js';

const NAME = 'ImobiBrasil';
/** Abaixo dos 20/minuto do ImobiBrasil, com folga para outro sistema que use o mesmo token. */
export const IMOBIBRASIL_MAX_PER_MINUTE = 18;

/* ---------------- token ---------------- */

/** Procura o token na resposta do login (o nome do campo pode variar entre versões da API). */
/** Nomes de campo que costumam trazer o token, em ordem de preferência. */
const TOKEN_KEYS = [
  'token',
  'accesstoken',
  'access_token',
  'authtoken',
  'auth_token',
  'apitoken',
  'api_token',
  'tokenacesso',
  'token_acesso',
  'jwt',
  'idtoken',
  'id_token',
  'bearer',
  'authorization',
  'x-authorization',
];
/** Onde o token costuma vir embrulhado (o ImobiBrasil responde `{ status, resultSet }`). */
const TOKEN_CONTAINERS = [
  'resultset',
  'data',
  'dados',
  'result',
  'retorno',
  'response',
  'payload',
  'auth',
  'session',
  'sessao',
  'user',
  'usuario',
  'account',
  'conta',
];

const JWT = /^[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}$/;

function asToken(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/^Bearer\s+/i, '');
  return t.length >= 16 && t.length <= 4000 && !/\s/.test(t) ? t : null;
}

function lowerKeys(o: Record<string, unknown>): Map<string, unknown> {
  return new Map(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v]));
}

/**
 * Acha o token na resposta do login. O ImobiBrasil não documenta este retorno, então procuramos
 * nos nomes e lugares de costume (inclusive `resultSet`), depois em qualquer campo cujo nome fale
 * de token e, por fim, em qualquer texto com cara de JWT.
 */
export function tokenFromLogin(body: unknown, depth = 0): string | null {
  if (depth > 5 || body === null || body === undefined) return null;
  if (typeof body === 'string') return depth === 0 || JWT.test(body.trim()) ? asToken(body) : null;
  if (Array.isArray(body)) {
    for (const item of body) {
      const found = tokenFromLogin(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof body !== 'object') return null;
  const o = lowerKeys(body as Record<string, unknown>);
  for (const key of TOKEN_KEYS) {
    const found = asToken(o.get(key));
    if (found) return found;
  }
  for (const key of TOKEN_CONTAINERS) {
    const v = o.get(key);
    if (typeof v === 'string' && depth === 0 && key === 'resultset') {
      const found = asToken(v);
      if (found) return found;
    }
    const found = tokenFromLogin(v, depth + 1);
    if (found) return found;
  }
  // Qualquer outro campo cujo nome fale de token (menos o de renovação, que não abre a API).
  for (const [key, v] of o) {
    if (/refresh/.test(key) || !/token|jwt|bearer|authori/.test(key)) continue;
    const found = asToken(v) ?? tokenFromLogin(v, depth + 1);
    if (found) return found;
  }
  for (const [key, v] of o) {
    if (/refresh/.test(key)) continue;
    if (typeof v === 'string' && JWT.test(v.trim())) return v.trim();
    if (v && typeof v === 'object') {
      const found = tokenFromLogin(v, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/** Token mandado no cabeçalho da resposta, quando não vem no corpo. */
export function tokenFromHeaders(headers: Record<string, string | string[] | undefined>): string | null {
  for (const name of [
    'authorization',
    'x-authorization',
    'token',
    'x-token',
    'x-access-token',
    'access-token',
  ]) {
    const v = headers[name];
    const found = asToken(Array.isArray(v) ? v[0] : v);
    if (found) return found;
  }
  return null;
}

/** Só os nomes dos campos da resposta (nunca os valores), para a mensagem de erro ajudar. */
export function responseShape(body: unknown, depth = 0): string {
  if (Array.isArray(body)) return `[${body.length ? responseShape(body[0], depth + 1) : ''}]`;
  if (!body || typeof body !== 'object') return typeof body;
  if (depth >= 2) return '{…}';
  const entries = Object.entries(body as Record<string, unknown>).slice(0, 15);
  return `{${entries
    .map(([k, v]) => (v && typeof v === 'object' ? `${k}: ${responseShape(v, depth + 1)}` : k))
    .join(', ')}}`;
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
  const body = parseJson(ensureOk(res, NAME), NAME);
  // O envelope `{ status: false, message }` com HTTP 200 é login recusado, não aceito.
  const status = (body as { status?: unknown } | null)?.status;
  if (status === false || status === 'false' || status === 'error' || status === 0) {
    const detail = apiMessage(res);
    throw new CrmError(
      'AUTH_FAILED',
      `O ImobiBrasil recusou o login${detail ? `: ${detail}` : ''}. Use o login e a senha do acesso administrador do CRM.`,
    );
  }
  const token = tokenFromLogin(body) ?? tokenFromHeaders(res.headers);
  if (!token)
    throw new CrmError(
      'BAD_RESPONSE',
      `O ImobiBrasil aceitou o login, mas o token não veio onde esperávamos. Resposta recebida (só os nomes dos campos): ${responseShape(body).slice(0, 300)}. Mande esta mensagem para o suporte do projeto.`,
    );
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

/**
 * Cota do ImobiBrasil (documentação da API): 20 pedidos por minuto em janela deslizante de 60 s,
 * **por cliente** — todos os tokens da mesma conta dividem as mesmas 20 vagas. Contamos por conta
 * (servidor + login; sem login, pelo resumo do token, nunca o token em si) e paramos em 18.
 * Quando o ImobiBrasil diz quanto falta (`X-RateLimit-Remaining`) ou manda esperar
 * (`Retry-After`), seguimos o que ele disse.
 */
const recent = new Map<string, number[]>();
const blockedUntil = new Map<string, number>();

function quotaKey(ctx: ConnectorContext, token: string) {
  const who = ctx.settings.apiLogin?.trim().toLowerCase() || `t:${token}`;
  return createHash('sha256')
    .update(`${imobibrasilServer(ctx)}|${who}`)
    .digest('hex')
    .slice(0, 24);
}

function waitMessage(seconds: number) {
  const s = Math.max(1, Math.ceil(seconds));
  return `Pausa de segurança: o ImobiBrasil aceita 20 pedidos por minuto por conta. Tente de novo em ${s} segundo${s === 1 ? '' : 's'}.`;
}

/** Quanto o pedido espera por uma vaga na cota antes de desistir (o resto da tela não trava). */
export const QUOTA_WAIT_MS = 10_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Pega uma vaga da cota. Se a próxima vaga abre em poucos segundos, espera por ela em vez de dar
 * erro (antes, abrir vários e-mails seguidos fazia a integração "cair" por alguns segundos).
 */
async function takeSlot(key: string, maxWaitMs = QUOTA_WAIT_MS): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    const now = Date.now();
    const until = blockedUntil.get(key) ?? 0;
    const list = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
    const freeAt = Math.max(until, list.length >= IMOBIBRASIL_MAX_PER_MINUTE ? list[0]! + 60_000 : 0);
    if (freeAt <= now) {
      list.push(now);
      if (recent.size > 5000) recent.clear();
      recent.set(key, list);
      return;
    }
    if (freeAt > deadline) throw new CrmError('RATE_LIMITED', waitMessage((freeAt - now) / 1000));
    await sleep(Math.min(freeAt - now + 25, 1_000));
  }
}

/** Segue os cabeçalhos de cota da resposta (429 com Retry-After, ou nenhuma vaga sobrando). */
function followQuota(key: string, res: HttpResponse, now = Date.now()) {
  const header = (name: string) => {
    const v = res.headers[name];
    return Number(Array.isArray(v) ? v[0] : v);
  };
  const retry = header('retry-after');
  if (res.status === 429) {
    const seconds = Number.isFinite(retry) && retry > 0 ? Math.min(retry, 3600) : 60;
    blockedUntil.set(key, now + seconds * 1000);
    throw new CrmError('RATE_LIMITED', waitMessage(seconds));
  }
  if (header('x-ratelimit-remaining') === 0) blockedUntil.set(key, now + 60_000);
}

export function resetImobibrasilCounters() {
  recent.clear();
  blockedUntil.clear();
  lastRenewal.clear();
}

export interface ApiRequest {
  readonly method?: 'GET' | 'POST';
  readonly query?: Record<string, string | number | undefined>;
  readonly body?: unknown;
}

/** Corpo padrão da API: `{ "status": true|false, "resultSet": … }` (erros trazem o texto em `resultSet`). */
interface Envelope {
  readonly status?: unknown;
  readonly resultSet?: unknown;
  readonly message?: unknown;
}

/**
 * Pedido autenticado a `https://api{1|2}.imobibrasil.app/v1/app/<rota>`, conforme o servidor da conta.
 * O token vai em `X-Authorization: Bearer <token>` (orientação do ImobiBrasil) e também no cabeçalho
 * `token`, que é como a documentação da API (api.json) descreve cada rota.
 */
/** Token em uso: o renovado neste pedido, se houve, senão o guardado. */
const currentToken = (ctx: ConnectorContext) =>
  ctx.session?.renewed?.apiToken ?? ctx.secrets.apiToken?.trim();

/** Falhas passageiras de rede ou do servidor do ImobiBrasil: vale tentar de novo uma vez. */
const TRANSIENT_STATUS = new Set([502, 503, 504]);
const isTransient = (e: unknown) =>
  e instanceof CrmError && (e.code === 'CONNECTION_FAILED' || e.code === 'TIMEOUT');

/** Última renovação automática por conta (evita pedir login a cada pedido se o problema é outro). */
const lastRenewal = new Map<string, number>();

/**
 * Renova o token com o login e a senha do CRM, quando o administrador deixou guardar a senha
 * ("renovar sozinho"). No máximo uma vez a cada 5 minutos por conta.
 */
async function renewToken(ctx: ConnectorContext, key: string): Promise<string | null> {
  const login = ctx.settings.apiLogin?.trim();
  const password = ctx.secrets.apiPassword;
  if (!login || !password || !ctx.session) return null;
  const now = Date.now();
  if (now - (lastRenewal.get(key) ?? 0) < 5 * 60_000) return null;
  lastRenewal.set(key, now);
  const { token, expiresAt } = await imobibrasilLogin(ctx.http, login, password);
  ctx.session.renewed = { apiToken: token, apiTokenExp: expiresAt ? String(expiresAt) : '' };
  return token;
}

export async function imobibrasilApi(ctx: ConnectorContext, route: string, req: ApiRequest = {}) {
  let token = currentToken(ctx);
  if (!token) throw new CrmError('NOT_SUPPORTED', 'Gere o token da API do ImobiBrasil nas configurações.');
  if (!/^[\w\-/.]*$/.test(route) || route.includes('..')) throw new CrmError('BAD_REQUEST', 'Rota inválida.');
  const url = new URL(route.replace(/^\/+/, ''), imobibrasilBase(imobibrasilServer(ctx)));
  for (const [k, v] of Object.entries(req.query ?? {}))
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  const key = quotaKey(ctx, ctx.secrets.apiToken?.trim() ?? token);
  const method = req.method ?? 'GET';
  const send = async (t: string) => {
    await takeSlot(key);
    const res = await ctx.http(url.toString(), {
      method,
      fixedHost: true,
      headers: {
        Accept: 'application/json',
        'X-Authorization': `Bearer ${t}`,
        token: t,
        ...(req.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
    });
    followQuota(key, res);
    return res;
  };
  // Leitura (GET) que falhou por rede ou por 502/503/504: uma segunda tentativa, 1 s depois.
  // Gravação (POST) não repete sozinha, para não cadastrar o mesmo cliente duas vezes.
  let res: HttpResponse;
  try {
    res = await send(token);
    if (method === 'GET' && TRANSIENT_STATUS.has(res.status)) {
      await sleep(1_000);
      res = await send(token);
    }
  } catch (e) {
    if (method !== 'GET' || !isTransient(e)) throw e;
    await sleep(1_000);
    res = await send(token);
  }
  if (res.status === 401 || res.status === 403) {
    const renewed = await renewToken(ctx, key).catch(() => null);
    if (renewed) {
      token = renewed;
      res = await send(token);
    }
  }
  if (res.status === 401 || res.status === 403) {
    const exp = tokenExpiry(token);
    throw new CrmError(
      'AUTH_FAILED',
      exp !== null && exp <= Date.now()
        ? 'O token da API do ImobiBrasil venceu. Gere um novo nas configurações (ou ligue “Renovar sozinho”).'
        : `O servidor ${imobibrasilServer(ctx)} do ImobiBrasil recusou o token. Confira se a sua conta é desse servidor (troque para o outro em “Servidor da sua conta”) ou gere um token novo.`,
    );
  }
  return res;
}

/** Pede e abre o envelope `{ status, resultSet }`; `status: false` vira mensagem do ImobiBrasil. */
export async function imobibrasilGet(
  ctx: ConnectorContext,
  route: string,
  query?: ApiRequest['query'],
): Promise<unknown> {
  return imobibrasilCall(ctx, route, { query }, true);
}

/** POST com corpo JSON; `status: false` vira a mensagem do ImobiBrasil (ex.: e-mail já cadastrado). */
export async function imobibrasilPost(ctx: ConnectorContext, route: string, body: unknown): Promise<unknown> {
  return imobibrasilCall(ctx, route, { method: 'POST', body }, false);
}

async function imobibrasilCall(
  ctx: ConnectorContext,
  route: string,
  req: ApiRequest,
  emptyIsList: boolean,
): Promise<unknown> {
  const res = await imobibrasilApi(ctx, route, req);
  let body: Envelope;
  try {
    body = JSON.parse(res.text()) as Envelope;
  } catch {
    throw new CrmError('BAD_RESPONSE', `O ImobiBrasil não respondeu em JSON (HTTP ${res.status}).`);
  }
  if (res.status >= 400 || body.status === false) {
    const said = [body.resultSet, body.message].find((v) => typeof v === 'string' && v.trim()) as
      string | undefined;
    // “Nenhum registro encontrado” e afins: lista vazia, não erro.
    if (emptyIsList && (res.status === 404 || (said && /nenhum|n[aã]o (foi )?encontrad/i.test(said))))
      return { data: [] };
    throw new CrmError(
      'BAD_RESPONSE',
      `O ImobiBrasil respondeu: ${said?.slice(0, 200) ?? `erro HTTP ${res.status}`}.`,
    );
  }
  return body.resultSet;
}

/** Confere o token na rota da documentação `GET /account/status` (`resultSet.statusConta`). */
async function checkToken(ctx: ConnectorContext): Promise<string> {
  const token = currentToken(ctx)!;
  const exp = tokenExpiry(token);
  if (exp !== null && exp <= Date.now() && !(ctx.settings.apiLogin && ctx.secrets.apiPassword))
    throw new CrmError(
      'AUTH_FAILED',
      'O token da API do ImobiBrasil venceu. Gere um novo nas configurações.',
    );
  let status: { statusConta?: unknown } | undefined;
  try {
    status = (await imobibrasilGet(ctx, 'account/status')) as typeof status;
  } catch (e) {
    // Algumas contas não liberam a rota de status: se a lista de imóveis responde, o token vale.
    if (!(e instanceof CrmError) || (e.code !== 'BAD_RESPONSE' && e.code !== 'AUTH_FAILED')) throw e;
    try {
      await imobibrasilGet(ctx, 'imovel/lista', { page: 1, per_page: 1 });
    } catch (e2) {
      if (e2 instanceof CrmError && e2.code === 'AUTH_FAILED') {
        // Será a conta do outro servidor? Testa lá antes de dizer que o token não vale.
        const other = imobibrasilServer(ctx) === '1' ? '2' : '1';
        const there = await imobibrasilGet(
          { ...ctx, settings: { ...ctx.settings, apiServer: other } },
          'imovel/lista',
          { page: 1, per_page: 1 },
        ).then(
          () => true,
          () => false,
        );
        if (there)
          throw new CrmError(
            'AUTH_FAILED',
            `O token é válido, mas a sua conta fica no servidor ${other} do ImobiBrasil. Troque em “Servidor da sua conta” e salve.`,
          );
      }
      throw e2;
    }
    const until = exp
      ? ` (vale até ${new Date(exp).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })})`
      : '';
    return `Token da API aceito no servidor ${imobibrasilServer(ctx)}${until}`;
  }
  if (status?.statusConta === false)
    throw new CrmError(
      'AUTH_FAILED',
      'O ImobiBrasil diz que a conta está inativa. Fale com o suporte deles.',
    );
  const until = exp
    ? ` (vale até ${new Date(exp).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })})`
    : '';
  return `Token da API aceito no servidor ${imobibrasilServer(ctx)}, conta ativa${until}`;
}

/* ---------------- imóveis pela API ---------------- */

/**
 * Imóveis com detalhes por busca: 1 pedido da lista + 1 por imóvel (cota de 20/minuto). Os detalhes
 * ficam guardados por 15 minutos, então buscas seguidas quase não gastam cota.
 */
const API_SEARCH_MAX = 8;
const detailsCache = new TtlCache<CrmProperty | null>(15 * 60_000, 500);

export function clearImobibrasilCache() {
  detailsCache.clear();
}

function purposeOf(finalidade: string | undefined): PropertyPurpose | undefined {
  const f = fold(finalidade ?? '');
  const sale = /vend/.test(f);
  const rent = /loca|alug/.test(f);
  return sale && rent ? 'venda-aluguel' : sale ? 'venda' : rent ? 'aluguel' : undefined;
}

/** O api.json declara `endereco` e `area` como "array": aceita lista (pega o primeiro) ou objeto. */
function one(v: unknown): Record<string, unknown> {
  const item = Array.isArray(v) ? v[0] : v;
  return item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
}

const positive = (n: number | undefined) => (n !== undefined && n > 0 ? n : undefined);

/** `area.privativa` etc. são listas de `{ valor, tipo }` ("120,50" e "m²"); fica o primeiro número. */
function areaOf(area: unknown): number | undefined {
  const a = one(area);
  for (const kind of ['privativa', 'construida', 'total', 'terreno']) {
    const list = Array.isArray(a[kind]) ? (a[kind] as unknown[]) : a[kind] ? [a[kind]] : [];
    for (const item of list) {
      const n = positive(
        toNumber(typeof item === 'object' && item ? (item as { valor?: unknown }).valor : item),
      );
      if (n) return n;
    }
  }
  return undefined;
}

/** Foto de destaque (ou a primeira) de `imagens: [{ url, destaque }]`. */
function photoOf(imagens: unknown): string | undefined {
  const list = (Array.isArray(imagens) ? imagens : []).filter(
    (i): i is Record<string, unknown> => !!i && typeof i === 'object',
  );
  const main = list.find((i) => i.destaque === true || i.destaque === 'true' || i.destaque === 1) ?? list[0];
  return safeHttpUrl(main?.url);
}

/** O `seoURL` pode vir só com o caminho: completa com o domínio do link do site, se houver. */
function urlOf(seoUrl: unknown, template: string | undefined, code: string): string | undefined {
  const fromTemplate = fillPropertyUrl(template, code);
  if (fromTemplate) return fromTemplate;
  const absolute = safeHttpUrl(seoUrl);
  if (absolute) return absolute;
  const path = toText(seoUrl);
  if (!path || !template) return undefined;
  try {
    return safeHttpUrl(new URL(path, new URL(template.replace('{codigo}', code)).origin).toString());
  } catch {
    return undefined;
  }
}

/**
 * `GET /imovel/dados/{codigoImovel}` → formato comum, com os mesmos campos do XML dos portais:
 * foto de destaque, preço, bairro e cidade (em `endereco`), área (em `area.privativa`…),
 * dormitórios, suítes, banheiros, vagas, título e link. Campos conforme o api.json do ImobiBrasil.
 */
export function toImobibrasilProperty(r: Record<string, unknown>, urlTemplate?: string): CrmProperty {
  const code = toText(r.referenciaImovel) ?? toText(r.codigoImovel) ?? '';
  const purpose = purposeOf(toText(r.finalidadeImovel));
  const price = positive(toNumber(r.valorEsperado));
  const end = one(r.endereco);
  const street = [toText(end.logradouro), toText(end.numero)].filter(Boolean).join(', ');
  const base: Omit<CrmProperty, 'title'> = compact({
    id: toText(r.codigoImovel) ?? code,
    code,
    type: toText(r.descricaoTipoImovel),
    purpose,
    salePrice: purpose === 'aluguel' ? undefined : price,
    rentPrice: purpose === 'aluguel' ? price : undefined,
    neighborhood: toText(end.bairro) ?? toText(pickFirst(r, 'bairro', 'bairroImovel')),
    city: toText(end.cidade) ?? toText(pickFirst(r, 'cidade', 'cidadeImovel')),
    state: toText(end.estado) ?? toText(pickFirst(r, 'estado', 'uf')),
    address: street || undefined,
    bedrooms: positive(toNumber(r.dormitorios)),
    suites: positive(toNumber(r.suites)),
    bathrooms: positive(toNumber(r.banheiros)),
    parking: positive(toNumber(r.garagem)),
    area: areaOf(r.area) ?? positive(toNumber(pickFirst(r, 'areaUtil', 'areaPrivativa'))),
    photo: photoOf(r.imagens),
    url: urlOf(r.seoURL, urlTemplate, code),
    description: shortDescription(r.descricaoImovel ?? r.seoDescricao),
  });
  return { ...base, title: toText(r.seoTitulo) ?? fallbackTitle(base) };
}

async function propertyDetails(ctx: ConnectorContext, codigo: string): Promise<CrmProperty | null> {
  const token = ctx.secrets.apiToken!.trim();
  const owner = createHash('sha256').update(token).digest('hex').slice(0, 16);
  return detailsCache.get(TtlCache.key('imobibrasil', imobibrasilServer(ctx), owner, codigo), async () => {
    const r = await imobibrasilGet(ctx, `imovel/dados/${encodeURIComponent(codigo)}`, {
      codigoImovel: codigo,
    });
    return r && typeof r === 'object' && !Array.isArray(r)
      ? toImobibrasilProperty(r as Record<string, unknown>, ctx.settings.propertyUrl)
      : null;
  });
}

/** `GET /imovel/lista` com os filtros da documentação; detalhes de cada um em `/imovel/dados`. */
async function searchByApi(ctx: ConnectorContext, query: ParsedPropertyQuery): Promise<PropertyResult> {
  const text = query.text.trim();
  const limit = Math.min(query.limit, API_SEARCH_MAX);
  const list = async (filter: Record<string, string | number | undefined>) => {
    const rs = (await imobibrasilGet(ctx, 'imovel/lista', {
      status: 'ativo',
      page: 1,
      per_page: limit,
      valorMaxImovel: query.maxPrice ? Math.round(query.maxPrice) : undefined,
      ...filter,
    })) as { data?: unknown; total_items?: unknown } | undefined;
    const data = Array.isArray(rs?.data) ? (rs.data as Record<string, unknown>[]) : [];
    return {
      codes: data.map((d) => toText(d.codigoImovel)).filter((c): c is string => !!c),
      total: toNumber(rs?.total_items),
    };
  };
  let found = await list(looksLikeCode(text) ? { referencia: text } : text ? { bairro: text } : {});
  // Nada no bairro? Tenta como cidade (“Jacareí”).
  if (!found.codes.length && text && !looksLikeCode(text)) found = await list({ cidade: text });
  const details = (await Promise.all(found.codes.slice(0, limit).map((c) => propertyDetails(ctx, c)))).filter(
    (p): p is CrmProperty => !!p,
  );
  // Finalidade e dormitórios mínimos são conferidos aqui (a API filtra por valor exato).
  const filtered = filterProperties(details, { ...query, text: '' });
  return { properties: filtered.properties, total: Math.max(found.total ?? 0, filtered.total) };
}

/* ---------------- cadastro de cliente (lead) pela API ---------------- */

/** Data de hoje no formato do ImobiBrasil (d/m/Y), no fuso de Brasília. */
export function todayBr(now = new Date()): string {
  return now.toLocaleDateString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/**
 * Corpo de `POST /pessoa/inserir` (campos do api.json). Só vai o que está preenchido: nome e
 * e-mail vêm do remetente, a origem de captação é "E-mail" e o tipo de pessoa e o telefone podem
 * ser completados por quem cadastra.
 */
export function personBody(lead: LeadInput, now = new Date()): Record<string, unknown> {
  const tipoPessoa = lead.personType ?? 'F';
  const info = [lead.propertyCode ? `Imóvel de interesse: ${lead.propertyCode}` : '', lead.message]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 3000);
  return compact({
    tipoCadastro: 'cliente',
    nomeResponsavel: lead.name.trim(),
    tipoPessoa,
    status: 'Ativo',
    // Pessoa jurídica: o nome do remetente costuma ser o da empresa.
    razaoSocial: tipoPessoa === 'J' ? lead.name.trim() : undefined,
    email: lead.email.trim(),
    telefone1: lead.phone?.trim() || undefined,
    clienteDesde: todayBr(now),
    origemCaptacao: 'E-mail',
    maisInfo: info || undefined,
  });
}

async function insertPerson(ctx: ConnectorContext, lead: LeadInput): Promise<{ message: string }> {
  const result = await imobibrasilPost(ctx, 'pessoa/inserir', personBody(lead));
  const code =
    result && typeof result === 'object'
      ? toText(pickFirst(result, 'codigoPessoa', 'codigo', 'id'))
      : toText(result);
  return {
    message: `${lead.name.trim()} cadastrado como cliente no ImobiBrasil${code && /^\d+$/.test(code) ? ` (código ${code})` : ''}.`,
  };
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

  /**
   * Com o XML, busca nele (sem gastar a cota da API e com fotos e preços completos).
   * Só com o token, busca pela API do ImobiBrasil.
   */
  async searchProperties(ctx, query) {
    if (ctx.settings.feedUrl?.trim()) return feedConnector.searchProperties!(ctx, query);
    if (ctx.secrets.apiToken?.trim()) return searchByApi(ctx, query);
    throw new CrmError(
      'NOT_SUPPORTED',
      'Gere o token da API ou informe o link do XML de imóveis do ImobiBrasil.',
    );
  },

  /**
   * Com o token da API: cadastra o remetente como cliente em `POST /pessoa/inserir`.
   * Sem ele, usa a API de Integração de Leads (opções avançadas), como antes.
   */
  async sendLead(ctx, lead) {
    if (ctx.secrets.apiToken?.trim()) return insertPerson(ctx, lead);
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
