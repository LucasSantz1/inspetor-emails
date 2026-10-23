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

function takeSlot(key: string, now = Date.now()) {
  const until = blockedUntil.get(key) ?? 0;
  if (until > now) throw new CrmError('RATE_LIMITED', waitMessage((until - now) / 1000));
  const list = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= IMOBIBRASIL_MAX_PER_MINUTE)
    throw new CrmError('RATE_LIMITED', waitMessage((list[0]! + 60_000 - now) / 1000));
  list.push(now);
  if (recent.size > 5000) recent.clear();
  recent.set(key, list);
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
export async function imobibrasilApi(ctx: ConnectorContext, route: string, req: ApiRequest = {}) {
  const token = ctx.secrets.apiToken?.trim();
  if (!token) throw new CrmError('NOT_SUPPORTED', 'Gere o token da API do ImobiBrasil nas configurações.');
  if (!/^[\w\-/.]*$/.test(route) || route.includes('..')) throw new CrmError('BAD_REQUEST', 'Rota inválida.');
  const url = new URL(route.replace(/^\/+/, ''), imobibrasilBase(imobibrasilServer(ctx)));
  for (const [k, v] of Object.entries(req.query ?? {}))
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  const key = quotaKey(ctx, token);
  takeSlot(key);
  const res = await ctx.http(url.toString(), {
    method: req.method ?? 'GET',
    fixedHost: true,
    headers: {
      Accept: 'application/json',
      'X-Authorization': `Bearer ${token}`,
      token,
      ...(req.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: req.body === undefined ? undefined : JSON.stringify(req.body),
  });
  followQuota(key, res);
  if (res.status === 401 || res.status === 403)
    throw new CrmError(
      'AUTH_FAILED',
      `O servidor ${imobibrasilServer(ctx)} do ImobiBrasil recusou o token. Confira se a sua conta é desse servidor (troque para o outro em “Servidor da sua conta”) ou gere um token novo.`,
    );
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
  const token = ctx.secrets.apiToken!.trim();
  const exp = tokenExpiry(token);
  if (exp !== null && exp <= Date.now())
    throw new CrmError(
      'AUTH_FAILED',
      'O token da API do ImobiBrasil venceu. Gere um novo nas configurações.',
    );
  const status = (await imobibrasilGet(ctx, 'account/status')) as { statusConta?: unknown } | undefined;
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

/** Até 5 imóveis com detalhes por busca: 1 pedido da lista + 1 por imóvel (cota de 20/minuto). */
const API_SEARCH_MAX = 5;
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

/** `GET /imovel/dados/{codigoImovel}` → formato comum. Campos conforme o api.json do ImobiBrasil. */
export function toImobibrasilProperty(r: Record<string, unknown>, urlTemplate?: string): CrmProperty {
  const code = toText(r.referenciaImovel) ?? toText(r.codigoImovel) ?? '';
  const purpose = purposeOf(toText(r.finalidadeImovel));
  const price = toNumber(r.valorEsperado);
  const base: Omit<CrmProperty, 'title'> = compact({
    id: toText(r.codigoImovel) ?? code,
    code,
    type: toText(r.descricaoTipoImovel),
    purpose,
    salePrice: purpose === 'aluguel' ? undefined : price,
    rentPrice: purpose === 'aluguel' ? price : undefined,
    neighborhood: toText(pickFirst(r, 'bairro', 'bairroImovel', 'endereco.bairro')),
    city: toText(pickFirst(r, 'cidade', 'cidadeImovel', 'endereco.cidade')),
    state: toText(pickFirst(r, 'estado', 'uf', 'endereco.estado')),
    bedrooms: toNumber(r.dormitorios),
    suites: toNumber(r.suites),
    bathrooms: toNumber(r.banheiros),
    parking: toNumber(r.garagem),
    area: toNumber(pickFirst(r, 'areaUtil', 'areaPrivativa', 'area')),
    url: fillPropertyUrl(urlTemplate, code) ?? safeHttpUrl(r.seoURL),
    description: shortDescription(r.descricaoImovel),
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
