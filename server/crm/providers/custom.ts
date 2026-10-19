import type { CrmContact, CrmProperty } from '../../../src/shared/crm-providers.js';
import { CrmError } from '../errors.js';
import { getJson } from '../http.js';
import {
  compact,
  fallbackTitle,
  fillPropertyUrl,
  filterProperties,
  fold,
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
 * API personalizada: liga qualquer CRM que tenha uma API JSON de busca, sem escrever código.
 * O usuário informa o endereço (com {q} no lugar do texto), o cabeçalho de autenticação,
 * onde fica a lista na resposta e de onde vem cada campo. Cada campo aceita alternativas
 * separadas por “|” (ex.: "nome|name").
 */

type FieldMap = Record<string, string>;

const DEFAULT_CONTACT_MAP: FieldMap = {
  id: 'id|codigo|Codigo|uuid',
  name: 'name|nome|Nome|full_name|razao_social',
  email: 'email|Email|e_mail|emails.0.email|emails.0.value|emails.0',
  phone: 'phone|telefone|celular|mobile|phones.0.number|phones.0.value|phones.0',
  company: 'company|empresa|organization.name',
  url: 'url|link',
};

const DEFAULT_PROPERTY_MAP: FieldMap = {
  id: 'id|codigo|Codigo|referencia',
  code: 'codigo|Codigo|referencia|reference|code|id',
  title: 'titulo|title|nome',
  type: 'tipo|type|categoria|Categoria',
  salePrice: 'valor_venda|preco_venda|sale_price|ValorVenda',
  rentPrice: 'valor_aluguel|valor_locacao|rent_price|ValorLocacao',
  neighborhood: 'bairro|neighborhood|Bairro|endereco.bairro',
  city: 'cidade|city|Cidade|endereco.cidade',
  state: 'uf|estado|state|UF',
  address: 'endereco|logradouro|address',
  bedrooms: 'dormitorios|quartos|bedrooms|Dormitorios',
  suites: 'suites',
  bathrooms: 'banheiros|bathrooms',
  parking: 'vagas|garagens|parking',
  area: 'area_privativa|area_util|area|AreaPrivativa',
  photo: 'foto|foto_destaque|fotos.0.url|fotos.0|photos.0.url|imagens.0.url',
  url: 'url|link',
  description: 'descricao|description',
};

function parseMap(raw: string | undefined, label: string): FieldMap {
  if (!raw?.trim()) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new CrmError('BAD_REQUEST', `“${label}” não é um JSON válido. Exemplo: {"name":"nome"}`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CrmError('BAD_REQUEST', `“${label}” deve ser um objeto JSON, como {"name":"nome"}.`);
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(([, v]) => typeof v === 'string' && v.trim()),
  ) as FieldMap;
}

const get = (row: unknown, map: FieldMap, field: string) =>
  map[field] ? pickFirst(row, ...map[field]!.split('|').map((s) => s.trim())) : undefined;

function headers(ctx: ConnectorContext): Record<string, string> {
  const name = ctx.settings.headerName?.trim();
  const value = ctx.secrets.headerValue?.trim();
  if (!name || !value) return {};
  if (!/^[A-Za-z0-9-]{1,64}$/.test(name))
    throw new CrmError('BAD_REQUEST', 'Nome do cabeçalho de autenticação inválido.');
  if (/[\r\n]/.test(value)) throw new CrmError('BAD_REQUEST', 'Valor do cabeçalho inválido.');
  return { [name]: value };
}

function buildUrl(template: string | undefined, q: string, what: string): { url: string; hasQuery: boolean } {
  if (!template?.trim()) throw new CrmError('NOT_SUPPORTED', `Informe o endereço de busca de ${what}.`);
  const hasQuery = template.includes('{q}');
  return { url: template.trim().replace(/\{q\}/g, encodeURIComponent(q)), hasQuery };
}

function listFrom(body: unknown, path: string | undefined, what: string): unknown[] {
  const list = path?.trim() ? pickFirst(body, path.trim()) : body;
  if (Array.isArray(list)) return list;
  // Sem caminho informado: tenta os nomes mais comuns.
  if (!path?.trim()) {
    const guess = pickFirst(
      body,
      'data',
      'items',
      'results',
      'result',
      'records',
      'contacts',
      'clientes',
      'imoveis',
    );
    if (Array.isArray(guess)) return guess;
  }
  throw new CrmError(
    'BAD_RESPONSE',
    `Não encontrei a lista de ${what} na resposta. Confira o “Caminho da lista”.`,
  );
}

async function fetchContacts(ctx: ConnectorContext, q: string): Promise<CrmContact[]> {
  const { url, hasQuery } = buildUrl(ctx.settings.contactsUrl, q, 'clientes');
  const body = await getJson(ctx.http, url, ctx.name, { headers: headers(ctx) });
  const map = { ...DEFAULT_CONTACT_MAP, ...parseMap(ctx.settings.contactMap, 'Campos do cliente') };
  let contacts = listFrom(body, ctx.settings.contactsPath, 'clientes').map((row, i): CrmContact => {
    const company = toText(get(row, map, 'company'));
    const url = safeHttpUrl(get(row, map, 'url'));
    return {
      id: toText(get(row, map, 'id')) ?? String(i),
      name: toText(get(row, map, 'name')) ?? '(sem nome)',
      emails: [toText(get(row, map, 'email'))].filter((x): x is string => !!x),
      phones: [toText(get(row, map, 'phone'))].filter((x): x is string => !!x),
      ...(company ? { company } : {}),
      ...(url ? { url } : {}),
    };
  });
  if (!hasQuery) {
    const wanted = fold(q);
    contacts = contacts.filter((c) => fold([c.name, ...c.emails, ...c.phones].join(' ')).includes(wanted));
  }
  return contacts.slice(0, 10);
}

async function fetchProperties(
  ctx: ConnectorContext,
  q: string,
): Promise<{ list: CrmProperty[]; hasQuery: boolean }> {
  const { url, hasQuery } = buildUrl(ctx.settings.propertiesUrl, q, 'imóveis');
  const body = await getJson(ctx.http, url, ctx.name, { headers: headers(ctx), maxBytes: 20 * 1024 * 1024 });
  const map = { ...DEFAULT_PROPERTY_MAP, ...parseMap(ctx.settings.propertyMap, 'Campos do imóvel') };
  const list = listFrom(body, ctx.settings.propertiesPath, 'imóveis').flatMap((row): CrmProperty[] => {
    const code = toText(get(row, map, 'code')) ?? toText(get(row, map, 'id'));
    if (!code) return [];
    const salePrice = positive(toNumber(get(row, map, 'salePrice')));
    const rentPrice = positive(toNumber(get(row, map, 'rentPrice')));
    const base = compact({
      id: toText(get(row, map, 'id')) ?? code,
      code,
      type: toText(get(row, map, 'type')),
      purpose: purposeFrom(salePrice, rentPrice),
      salePrice,
      rentPrice,
      neighborhood: toText(get(row, map, 'neighborhood')),
      city: toText(get(row, map, 'city')),
      state: toText(get(row, map, 'state')),
      address: toText(get(row, map, 'address')),
      bedrooms: positive(toNumber(get(row, map, 'bedrooms'))),
      suites: positive(toNumber(get(row, map, 'suites'))),
      bathrooms: positive(toNumber(get(row, map, 'bathrooms'))),
      parking: positive(toNumber(get(row, map, 'parking'))),
      area: positive(toNumber(get(row, map, 'area'))),
      photo: safeHttpUrl(get(row, map, 'photo')),
      url: safeHttpUrl(get(row, map, 'url')) ?? fillPropertyUrl(ctx.settings.propertyUrl, code),
      description: shortDescription(get(row, map, 'description')),
    });
    return [{ ...base, title: toText(get(row, map, 'title')) ?? fallbackTitle(base) }];
  });
  return { list, hasQuery };
}

export const customConnector: CrmConnector = {
  async test(ctx) {
    const parts: string[] = [];
    if (ctx.settings.contactsUrl?.trim()) {
      const contacts = await fetchContacts(ctx, 'a');
      parts.push(`clientes OK (${plural(contacts.length, 'resultado', 'resultados')} para “a”)`);
    }
    if (ctx.settings.propertiesUrl?.trim()) {
      const { list } = await fetchProperties(ctx, '');
      parts.push(`imóveis OK (${plural(list.length, 'imóvel lido', 'imóveis lidos')})`);
    }
    if (!parts.length)
      throw new CrmError('BAD_REQUEST', 'Informe ao menos um endereço de busca (clientes ou imóveis).');
    return { message: `Conectado: ${parts.join(' · ')}.` };
  },
  searchContacts: fetchContacts,
  async searchProperties(ctx, query) {
    const { list, hasQuery } = await fetchProperties(ctx, query.text);
    // Se a API já filtrou pelo texto, aqui só aplicamos finalidade, quartos e preço.
    return filterProperties(list, hasQuery ? { ...query, text: '' } : query);
  },
};
