import type { CrmProperty } from '../../../src/shared/crm-providers.js';
import { TtlCache } from '../cache.js';
import { ENDPOINTS } from '../endpoints.js';
import { CrmError } from '../errors.js';
import { getJson } from '../http.js';
import {
  compact,
  fallbackTitle,
  fillPropertyUrl,
  filterProperties,
  looksLikeCode,
  pickFirst,
  positive,
  purposeFrom,
  safeHttpUrl,
  shortDescription,
  toNumber,
  toText,
} from '../normalize.js';
import { plural, type ConnectorContext, type CrmConnector } from '../types.js';

/**
 * Jetimob — webservice de imóveis: GET /webservice/{chave}/imoveis?v=6&page=&pageSize=.
 * A chave vai no caminho; não há busca por texto, então a lista é baixada (até 2.000 imóveis),
 * guardada 15 minutos e filtrada aqui. Busca por código usa o filtro `codigos` da própria API.
 * Os nomes de campos mudam entre versões; por isso cada campo aceita alguns nomes.
 */

const cache = new TtlCache<CrmProperty[]>(15 * 60_000);
const PAGE_SIZE = 100;
const MAX_PAGES = 20;

function keyOf(ctx: ConnectorContext): string {
  const key = ctx.secrets.key?.trim();
  if (!key) throw new CrmError('BAD_REQUEST', 'Informe a chave do webservice do Jetimob.');
  if (!/^[A-Za-z0-9_-]+$/.test(key))
    throw new CrmError('BAD_REQUEST', 'A chave do Jetimob tem caracteres inválidos.');
  return key;
}

function url(ctx: ConnectorContext, params: Record<string, string>): string {
  const u = new URL(`${ENDPOINTS.jetimob}/webservice/${keyOf(ctx)}/imoveis`);
  u.searchParams.set('v', '6');
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

export function jetimobToProperty(
  r: Record<string, unknown>,
  template: string | undefined,
): CrmProperty | null {
  const code = toText(pickFirst(r, 'codigo', 'referencia', 'id_imovel'));
  if (!code) return null;
  const salePrice = positive(toNumber(pickFirst(r, 'valor_venda', 'preco_venda', 'valor')));
  const rentPrice = positive(toNumber(pickFirst(r, 'valor_locacao', 'valor_aluguel', 'preco_locacao')));
  const images = pickFirst(r, 'imagens', 'fotos', 'images');
  const firstImage = Array.isArray(images) ? images[0] : undefined;
  const base = compact({
    id: toText(pickFirst(r, 'id_imovel', 'id')) ?? code,
    code,
    type: toText(pickFirst(r, 'subtipo', 'tipo', 'tipo_imovel')),
    purpose: purposeFrom(salePrice, rentPrice),
    salePrice,
    rentPrice,
    neighborhood: toText(pickFirst(r, 'endereco_bairro', 'bairro')),
    city: toText(pickFirst(r, 'endereco_cidade', 'cidade')),
    state: toText(pickFirst(r, 'endereco_estado', 'estado', 'uf')),
    address: toText(pickFirst(r, 'endereco_logradouro', 'logradouro', 'endereco')),
    bedrooms: positive(toNumber(pickFirst(r, 'dormitorios', 'quartos'))),
    suites: positive(toNumber(r.suites)),
    bathrooms: positive(toNumber(r.banheiros)),
    parking: positive(toNumber(pickFirst(r, 'garagens', 'vagas'))),
    area: positive(toNumber(pickFirst(r, 'area_privativa', 'area_util', 'area_total'))),
    photo: safeHttpUrl(
      typeof firstImage === 'string' ? firstImage : pickFirst(firstImage, 'link', 'link_thumb', 'url', 'src'),
    ),
    url: safeHttpUrl(pickFirst(r, 'url', 'link', 'url_imovel')) ?? fillPropertyUrl(template, code),
    description: shortDescription(pickFirst(r, 'descricao_anuncio', 'descricao', 'observacoes')),
  });
  return { ...base, title: toText(pickFirst(r, 'titulo_anuncio', 'titulo')) ?? fallbackTitle(base) };
}

function rows(body: unknown): Record<string, unknown>[] {
  const data = pickFirst(body, 'data', 'result', 'imoveis');
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (Array.isArray(body)) return body as Record<string, unknown>[];
  throw new CrmError('BAD_RESPONSE', 'Resposta inesperada do Jetimob.');
}

async function loadAll(ctx: ConnectorContext): Promise<CrmProperty[]> {
  const template = ctx.settings.propertyUrl;
  return cache.get(TtlCache.key('jetimob', keyOf(ctx), template ?? ''), async () => {
    const all: CrmProperty[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const body = await getJson(
        ctx.http,
        url(ctx, { page: String(page), pageSize: String(PAGE_SIZE) }),
        ctx.name,
        { fixedHost: true, timeoutMs: 30_000 },
      );
      const list = rows(body);
      all.push(...list.map((r) => jetimobToProperty(r, template)).filter((p): p is CrmProperty => !!p));
      const totalPages = toNumber(pickFirst(body, 'totalPages', 'total_pages')) ?? 1;
      if (page >= totalPages || list.length < PAGE_SIZE) break;
    }
    return all;
  });
}

export const jetimobConnector: CrmConnector = {
  async test(ctx) {
    const body = await getJson(ctx.http, url(ctx, { page: '1', pageSize: '1' }), ctx.name, {
      fixedHost: true,
    });
    const total = toNumber(pickFirst(body, 'total'));
    return {
      message:
        total !== undefined
          ? `Conectado: ${plural(total, 'imóvel', 'imóveis')} no Jetimob.`
          : 'Conectado ao Jetimob.',
    };
  },
  async searchProperties(ctx, query) {
    const text = query.text.trim();
    if (looksLikeCode(text)) {
      const body = await getJson(ctx.http, url(ctx, { codigos: text }), ctx.name, { fixedHost: true });
      const list = rows(body)
        .map((r) => jetimobToProperty(r, ctx.settings.propertyUrl))
        .filter((p): p is CrmProperty => !!p);
      if (list.length) return { properties: list.slice(0, query.limit), total: list.length };
    }
    return filterProperties(await loadAll(ctx), query);
  },
};
