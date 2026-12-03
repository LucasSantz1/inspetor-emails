import type { CrmContact, CrmProperty } from '../../../src/shared/crm-providers.js';
import { CrmError } from '../errors.js';
import { ensureOk, parseJson } from '../http.js';
import {
  compact,
  fallbackTitle,
  fillPropertyUrl,
  looksLikeCode,
  positive,
  purposeFrom,
  safeHttpUrl,
  shortDescription,
  toNumber,
  toText,
  type ParsedPropertyQuery,
} from '../normalize.js';
import { isEmailQuery, plural, type ConnectorContext, type CrmConnector } from '../types.js';

/**
 * Vista CRM — API REST (vistasoft.com.br/api).
 * GET {endereço}/imoveis/listar?key=…&pesquisa={json}, sempre com “Accept: application/json”.
 * A API só devolve os campos pedidos em `fields` e recusa campos que a conta não tem; por
 * isso pedimos um conjunto completo e, se recusar, repetimos com o mínimo.
 */

const PROPERTY_FIELDS = [
  'Codigo',
  'Categoria',
  'TituloSite',
  'Bairro',
  'Cidade',
  'UF',
  'Endereco',
  'Numero',
  'ValorVenda',
  'ValorLocacao',
  'Dormitorios',
  'Suites',
  'Vagas',
  'AreaPrivativa',
  'FotoDestaque',
  'DescricaoWeb',
];
const PROPERTY_FIELDS_MINIMAL = [
  'Codigo',
  'Categoria',
  'Bairro',
  'Cidade',
  'ValorVenda',
  'ValorLocacao',
  'FotoDestaque',
];

const CONTACT_FIELDS = [
  'Codigo',
  'Nome',
  'EmailResidencial',
  'EmailComercial',
  'FoneCelular',
  'FonePrincipal',
];
const CONTACT_FIELDS_MINIMAL = ['Codigo', 'Nome'];

type Pesquisa = {
  fields: string[];
  filter?: Record<string, unknown>;
  order?: Record<string, 'asc' | 'desc'>;
  paginacao: { pagina: number; quantidade: number };
};

class FieldRejected extends Error {}

function baseUrl(ctx: ConnectorContext): string {
  let host = ctx.settings.host?.trim().replace(/\/+$/, '') ?? '';
  if (!host) throw new CrmError('BAD_REQUEST', 'Informe o endereço da API do Vista.');
  if (!/^https?:\/\//i.test(host)) host = `https://${host}`;
  return host;
}

async function call(
  ctx: ConnectorContext,
  path: string,
  pesquisa: Pesquisa,
  showTotal = false,
): Promise<Record<string, unknown>> {
  const key = ctx.secrets.key?.trim();
  if (!key) throw new CrmError('BAD_REQUEST', 'Informe a chave da API do Vista.');
  const url = new URL(`${baseUrl(ctx)}/${path}`);
  url.searchParams.set('key', key);
  url.searchParams.set('pesquisa', JSON.stringify(pesquisa));
  if (showTotal) url.searchParams.set('showtotal', '1');
  // Endereços antigos do Vista são http://…vistahost.com.br; aceitamos só nesse domínio.
  const base = new URL(baseUrl(ctx));
  const allowHttp = base.protocol === 'http:' && base.hostname.toLowerCase().endsWith('.vistahost.com.br');
  const res = await ctx.http(url.toString(), { headers: { Accept: 'application/json' }, allowHttp });
  if (res.status === 400 || res.status === 401) {
    let detail: string;
    try {
      const body = JSON.parse(res.text()) as { message?: unknown };
      detail = Array.isArray(body.message) ? body.message.join(' ') : String(body.message ?? '');
    } catch {
      detail = '';
    }
    if (/chave|key/i.test(detail) || res.status === 401) {
      throw new CrmError('AUTH_FAILED', 'O Vista recusou a chave da API. Confira a chave e o endereço.');
    }
    if (/campo|field/i.test(detail)) throw new FieldRejected(detail);
    throw new CrmError(
      'BAD_RESPONSE',
      `O Vista recusou a busca${detail ? `: ${detail.slice(0, 200)}` : '.'}`,
    );
  }
  const body = parseJson(ensureOk(res, ctx.name), ctx.name);
  if (Array.isArray(body)) return {};
  if (!body || typeof body !== 'object') throw new CrmError('BAD_RESPONSE', 'Resposta inesperada do Vista.');
  return body as Record<string, unknown>;
}

/** Os registros vêm como um objeto { "123": {…}, "124": {…}, total, paginas… }. */
function records(body: Record<string, unknown>): Record<string, unknown>[] {
  return Object.values(body).filter(
    (v): v is Record<string, unknown> => !!v && typeof v === 'object' && 'Codigo' in (v as object),
  );
}

function toProperty(r: Record<string, unknown>, template: string | undefined): CrmProperty {
  const code = toText(r.Codigo) ?? '';
  const salePrice = positive(toNumber(r.ValorVenda));
  const rentPrice = positive(toNumber(r.ValorLocacao));
  const street = [toText(r.Endereco), toText(r.Numero)].filter(Boolean).join(', ');
  const base = compact({
    id: code,
    code,
    type: toText(r.Categoria),
    purpose: purposeFrom(salePrice, rentPrice),
    salePrice,
    rentPrice,
    neighborhood: toText(r.Bairro),
    city: toText(r.Cidade),
    state: toText(r.UF),
    address: street || undefined,
    bedrooms: positive(toNumber(r.Dormitorios)),
    suites: positive(toNumber(r.Suites)),
    parking: positive(toNumber(r.Vagas)),
    area: positive(toNumber(r.AreaPrivativa)),
    photo: safeHttpUrl(r.FotoDestaque),
    url: fillPropertyUrl(template, code),
    description: shortDescription(r.DescricaoWeb),
  });
  return { ...base, title: toText(r.TituloSite) ?? fallbackTitle(base) };
}

function propertyFilter(query: ParsedPropertyQuery, textField: 'Bairro' | 'Cidade'): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  const text = query.text.trim();
  if (text) filter[looksLikeCode(text) ? 'Codigo' : textField] = looksLikeCode(text) ? text : ['like', text];
  const priceField = query.purpose === 'aluguel' ? 'ValorLocacao' : 'ValorVenda';
  if (query.purpose !== 'qualquer') filter[priceField] = ['>', 0];
  if (query.maxPrice) filter[priceField] = [1, query.maxPrice];
  if (query.minBedrooms) filter.Dormitorios = ['>=', query.minBedrooms];
  return filter;
}

async function searchProperties(
  ctx: ConnectorContext,
  query: ParsedPropertyQuery,
  fields = PROPERTY_FIELDS,
): Promise<{ properties: CrmProperty[]; total: number }> {
  try {
    const run = async (textField: 'Bairro' | 'Cidade') => {
      const body = await call(
        ctx,
        'imoveis/listar',
        {
          fields,
          filter: propertyFilter(query, textField),
          paginacao: { pagina: 1, quantidade: query.limit },
        },
        true,
      );
      const list = records(body).map((r) => toProperty(r, ctx.settings.propertyUrl));
      return { properties: list, total: toNumber(body.total) ?? list.length };
    };
    const first = await run('Bairro');
    // Nada no bairro? Tenta como cidade (“Jacareí”).
    if (!first.properties.length && query.text.trim() && !looksLikeCode(query.text)) return run('Cidade');
    return first;
  } catch (e) {
    if (e instanceof FieldRejected && fields !== PROPERTY_FIELDS_MINIMAL) {
      // Tira só o campo recusado (“Campo DescricaoWeb não está disponível”); sem nome, usa o mínimo.
      const rejected = /campo\s+([A-Za-z0-9_]+)/i.exec(e.message)?.[1];
      const next =
        rejected && fields.includes(rejected)
          ? fields.filter((f) => f !== rejected)
          : PROPERTY_FIELDS_MINIMAL;
      return searchProperties(ctx, query, next.length > 1 ? next : PROPERTY_FIELDS_MINIMAL);
    }
    if (e instanceof FieldRejected)
      throw new CrmError('BAD_RESPONSE', `O Vista recusou os campos: ${e.message.slice(0, 200)}`);
    throw e;
  }
}

function toContact(r: Record<string, unknown>): CrmContact {
  const emails = [toText(r.EmailResidencial), toText(r.EmailComercial)].filter((x): x is string => !!x);
  const phones = [toText(r.FoneCelular), toText(r.FonePrincipal)].filter((x): x is string => !!x);
  return {
    id: toText(r.Codigo) ?? '',
    name: toText(r.Nome) ?? '(sem nome)',
    emails: [...new Set(emails)],
    phones: [...new Set(phones)],
  };
}

async function searchContacts(
  ctx: ConnectorContext,
  query: string,
  fields = CONTACT_FIELDS,
): Promise<CrmContact[]> {
  const email = isEmailQuery(query);
  try {
    if (email) {
      const results: CrmContact[] = [];
      for (const field of ['EmailResidencial', 'EmailComercial']) {
        const body = await call(ctx, 'clientes/listar', {
          fields,
          filter: { [field]: query.trim() },
          paginacao: { pagina: 1, quantidade: 5 },
        });
        results.push(...records(body).map(toContact));
        if (results.length) break;
      }
      return results;
    }
    const body = await call(ctx, 'clientes/listar', {
      fields,
      filter: { Nome: ['like', query.trim()] },
      paginacao: { pagina: 1, quantidade: 10 },
    });
    return records(body).map(toContact);
  } catch (e) {
    if (e instanceof FieldRejected && fields !== CONTACT_FIELDS_MINIMAL && !email)
      return searchContacts(ctx, query, CONTACT_FIELDS_MINIMAL);
    if (e instanceof FieldRejected)
      throw new CrmError(
        'BAD_RESPONSE',
        'Esta conta do Vista não libera a busca de clientes por e-mail pela API.',
      );
    throw e;
  }
}

export const vistaConnector: CrmConnector = {
  async test(ctx) {
    try {
      const body = await call(
        ctx,
        'imoveis/listar',
        { fields: ['Codigo'], paginacao: { pagina: 1, quantidade: 1 } },
        true,
      );
      const total = toNumber(body.total);
      return {
        message:
          total !== undefined
            ? `Conectado: ${plural(total, 'imóvel', 'imóveis')} no Vista.`
            : 'Conectado ao Vista.',
      };
    } catch (e) {
      if (e instanceof FieldRejected) return { message: 'Conectado ao Vista.' };
      throw e;
    }
  },
  searchProperties: (ctx, query) => searchProperties(ctx, query),
  searchContacts: (ctx, query) => searchContacts(ctx, query),
};
