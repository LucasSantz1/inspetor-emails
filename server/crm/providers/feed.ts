import type { CrmProperty } from '../../../src/shared/crm-providers.js';
import { TtlCache } from '../cache.js';
import { CrmError } from '../errors.js';
import { ensureOk } from '../http.js';
import { fillPropertyUrl, filterProperties } from '../normalize.js';
import { plural, type ConnectorContext, type CrmConnector } from '../types.js';
import { parsePropertyFeed } from '../xml-feed.js';

/** Listas baixadas ficam 15 minutos em memória: buscar de novo é instantâneo. */
const feedCache = new TtlCache<CrmProperty[]>(15 * 60_000);
const FEED_MAX_BYTES = 40 * 1024 * 1024;

export function clearFeedCache() {
  feedCache.clear();
}

export async function loadFeed(ctx: ConnectorContext): Promise<CrmProperty[]> {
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
