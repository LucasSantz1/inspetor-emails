import type { CrmProperty } from '../../../src/shared/crm-providers.js';
import { TtlCache } from '../cache.js';
import { ENDPOINTS } from '../endpoints.js';
import { CrmError } from '../errors.js';
import { ensureOk, parseJson } from '../http.js';
import { fillPropertyUrl, filterProperties } from '../normalize.js';
import { plural, type ConnectorContext, type CrmConnector } from '../types.js';
import { parsePropertyFeed } from '../xml-feed.js';

/** Listas baixadas ficam 15 minutos em memória: buscar de novo é instantâneo. */
const feedCache = new TtlCache<CrmProperty[]>(15 * 60_000);
const FEED_MAX_BYTES = 40 * 1024 * 1024;

export function clearFeedCache() {
  feedCache.clear();
}

async function loadFeed(ctx: ConnectorContext): Promise<CrmProperty[]> {
  const url = ctx.settings.feedUrl?.trim();
  if (!url) throw new CrmError('BAD_REQUEST', 'Informe o link do XML de imóveis.');
  const template = ctx.settings.propertyUrl;
  return feedCache.get(TtlCache.key('feed', url, template ?? ''), async () => {
    const res = ensureOk(
      await ctx.http(url, {
        timeoutMs: 45_000,
        maxBytes: FEED_MAX_BYTES,
        headers: { Accept: 'application/xml, text/xml, */*' },
      }),
      ctx.name,
    );
    return parsePropertyFeed(res.text(), (code) => fillPropertyUrl(template, code));
  });
}

/** XML dos portais: serve ImobiBrasil, Kenlo e qualquer outro sistema imobiliário. */
export const feedConnector: CrmConnector = {
  async test(ctx) {
    const list = await loadFeed(ctx);
    if (!list.length) return { message: 'O XML foi lido, mas está sem imóveis ativos.' };
    return { message: `${plural(list.length, 'imóvel encontrado', 'imóveis encontrados')} no XML.` };
  },
  async searchProperties(ctx, query) {
    return filterProperties(await loadFeed(ctx), query);
  },
};

/**
 * ImobiBrasil: imóveis pelo XML + cadastro de lead pela “API de Integração de Leads”
 * (documentada em ajuda.imobibrasil.com.br). Limite do ImobiBrasil: 20 pedidos/minuto.
 */
export const imobibrasilConnector: CrmConnector = {
  ...feedConnector,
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
