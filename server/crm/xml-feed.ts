import { XMLParser } from 'fast-xml-parser';
import type { CrmProperty } from '../../src/shared/crm-providers.js';
import { CrmError } from './errors.js';
import {
  compact,
  fallbackTitle,
  pickFirst,
  positive,
  purposeFrom,
  safeHttpUrl,
  shortDescription,
  toNumber,
  toText,
} from './normalize.js';

/**
 * Leitura do XML que os sistemas imobiliários enviam aos portais. É o caminho que funciona
 * com quase qualquer CRM imobiliário, mesmo sem API.
 *
 * Formatos aceitos:
 * - VRSync (Viva Real / ZAP / Grupo OLX): ListingDataFeed > Listings > Listing
 * - “Carga ZAP” (formato antigo, ainda comum): Carga > Imoveis > Imovel
 */

const ARRAYS = new Set(['Listing', 'Item', 'Imovel', 'Foto', 'Media']);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: true,
  isArray: (name) => ARRAYS.has(name),
});

/** Tipos do VRSync (em inglês) para o nome usado no Brasil. */
const VRSYNC_TYPES: Record<string, string> = {
  apartment: 'Apartamento',
  home: 'Casa',
  condo: 'Casa de condomínio',
  sobrado: 'Sobrado',
  'village house': 'Casa de vila',
  penthouse: 'Cobertura',
  flat: 'Flat',
  kitnet: 'Kitnet',
  studio: 'Studio',
  'land lot': 'Terreno',
  'farm ranch': 'Chácara/Sítio',
  office: 'Sala comercial',
  consultorio: 'Consultório',
  business: 'Ponto comercial',
  retail: 'Loja',
  'edificio residencial': 'Prédio residencial',
  building: 'Prédio',
  industrial: 'Galpão',
  warehouse: 'Galpão',
  agricultural: 'Área rural',
  hotel: 'Hotel/Pousada',
};

export function vrsyncType(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const last = raw.split('/').pop()!.trim();
  return VRSYNC_TYPES[last.toLowerCase()] ?? last;
}

function photosOf(media: unknown): string | undefined {
  const blocks = Array.isArray(media) ? media : [media];
  const items = blocks.flatMap((m) => {
    const it = (m as { Item?: unknown[] } | undefined)?.Item;
    return Array.isArray(it) ? it : [];
  });
  const images = items.filter((i) => {
    const medium = toText((i as Record<string, unknown>)?.['@_medium']);
    return !medium || medium === 'image';
  });
  const primary =
    images.find((i) => toText((i as Record<string, unknown>)['@_primary']) === 'true') ?? images[0];
  return safeHttpUrl(primary);
}

function fromVrsync(
  listing: Record<string, unknown>,
  propertyUrl: (code: string) => string | undefined,
): CrmProperty | null {
  const code = toText(listing.ListingID);
  if (!code) return null;
  const d = (listing.Details ?? {}) as Record<string, unknown>;
  const loc = (listing.Location ?? {}) as Record<string, unknown>;
  const transaction = (toText(listing.TransactionType) ?? '').toLowerCase();
  let salePrice = positive(toNumber(d.ListPrice));
  let rentPrice = positive(toNumber(d.RentalPrice));
  if (transaction === 'for rent') salePrice = undefined;
  if (transaction === 'for sale') rentPrice = undefined;
  const street = [toText(loc.Address), toText(loc.StreetNumber)].filter(Boolean).join(', ');
  const base = compact({
    id: code,
    code,
    type: vrsyncType(toText(d.PropertyType)),
    purpose: purposeFrom(salePrice, rentPrice),
    salePrice,
    rentPrice,
    neighborhood: toText(loc.Neighborhood),
    city: toText(loc.City),
    state: toText((loc.State as Record<string, unknown>)?.['@_abbreviation']) ?? toText(loc.State),
    address: street || undefined,
    bedrooms: positive(toNumber(d.Bedrooms)),
    suites: positive(toNumber(d.Suites)),
    bathrooms: positive(toNumber(d.Bathrooms)),
    parking: positive(toNumber(d.Garage)),
    area: positive(toNumber(d.LivingArea)) ?? positive(toNumber(d.LotArea)),
    photo: photosOf(listing.Media),
    url: safeHttpUrl(listing.DetailViewUrl) ?? propertyUrl(code),
    description: shortDescription(d.Description),
  });
  return { ...base, title: toText(listing.Title) ?? fallbackTitle(base) };
}

function fromCargaZap(
  imovel: Record<string, unknown>,
  propertyUrl: (code: string) => string | undefined,
): CrmProperty | null {
  const code = toText(pickFirst(imovel, 'CodigoImovel', 'Codigo', 'Referencia'));
  if (!code) return null;
  const salePrice = positive(toNumber(imovel.PrecoVenda));
  const rentPrice = positive(toNumber(imovel.PrecoLocacao));
  const fotos = (imovel.Fotos as { Foto?: unknown[] } | undefined)?.Foto ?? [];
  const principal = fotos.find((f) => toText((f as Record<string, unknown>).Principal) === '1') ?? fotos[0];
  const street = [toText(imovel.Endereco), toText(imovel.Numero)].filter(Boolean).join(', ');
  const base = compact({
    id: code,
    code,
    type: toText(imovel.SubTipoImovel) ?? toText(imovel.TipoImovel),
    purpose: purposeFrom(salePrice, rentPrice),
    salePrice,
    rentPrice,
    neighborhood: toText(imovel.Bairro),
    city: toText(imovel.Cidade),
    state: toText(pickFirst(imovel, 'UF', 'Estado')),
    address: street || undefined,
    bedrooms: positive(toNumber(imovel.QtdDormitorios)),
    suites: positive(toNumber(imovel.QtdSuites)),
    bathrooms: positive(toNumber(imovel.QtdBanheiros)),
    parking: positive(toNumber(imovel.QtdVagas)),
    area: positive(toNumber(imovel.AreaUtil)) ?? positive(toNumber(imovel.AreaTotal)),
    photo: safeHttpUrl(pickFirst(principal, 'URLArquivo', 'URL', 'Url')),
    url: safeHttpUrl(pickFirst(imovel, 'URL', 'Link', 'UrlImovel')) ?? propertyUrl(code),
    description: shortDescription(imovel.Observacao),
  });
  return { ...base, title: toText(pickFirst(imovel, 'TituloImovel', 'Titulo')) ?? fallbackTitle(base) };
}

export function parsePropertyFeed(
  xml: string,
  propertyUrl: (code: string) => string | undefined = () => undefined,
): CrmProperty[] {
  // Recusa entidades declaradas no documento (ataque “billion laughs”).
  if (/<!ENTITY/i.test(xml.slice(0, 20_000))) {
    throw new CrmError('BAD_RESPONSE', 'O XML declara entidades, o que não é permitido por segurança.');
  }
  if (!/^\s*(<\?xml|<)/.test(xml)) {
    throw new CrmError('BAD_RESPONSE', 'O link não devolveu um XML. Confira se é o link do XML dos portais.');
  }
  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml) as Record<string, unknown>;
  } catch {
    throw new CrmError('BAD_RESPONSE', 'O XML está corrompido ou incompleto.');
  }
  const listings = pickFirst(doc, 'ListingDataFeed.Listings.Listing');
  if (Array.isArray(listings)) {
    return listings
      .map((l) => fromVrsync(l as Record<string, unknown>, propertyUrl))
      .filter((p): p is CrmProperty => !!p);
  }
  const imoveis = pickFirst(doc, 'Carga.Imoveis.Imovel', 'Imoveis.Imovel');
  if (Array.isArray(imoveis)) {
    return imoveis
      .map((i) => fromCargaZap(i as Record<string, unknown>, propertyUrl))
      .filter((p): p is CrmProperty => !!p);
  }
  if (pickFirst(doc, 'ListingDataFeed') !== undefined || pickFirst(doc, 'Carga') !== undefined) return [];
  throw new CrmError(
    'BAD_RESPONSE',
    'Formato de XML não reconhecido. Use o XML dos portais no padrão ZAP/Viva Real (VRSync) ou “Carga ZAP”.',
  );
}
