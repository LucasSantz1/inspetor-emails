import { registrableDomain } from '../domain/domain.js';
import { getHeader } from '../mime/headers.js';
import type { ParsedEmail } from '../types.js';
import { ABUSED_TLDS, BRANDS, COMMON_SUBDOMAIN, type BrandDefinition } from './lexicon.js';

export type BrandMatch =
  | { readonly kind: 'official'; readonly brand: BrandDefinition }
  | { readonly kind: 'related'; readonly brand: BrandDefinition }
  | { readonly kind: 'unrelated'; readonly brand: BrandDefinition };

/** Fatos sobre o remetente calculados uma vez e compartilhados pelas regras. */
export interface SenderProfile {
  readonly domain: string;
  readonly organization: string;
  readonly brand: BrandMatch | null;
  /** Domínio que aparece no nome exibido e difere do endereço real. */
  readonly displayNameDomain: string | null;
  /** Motivo pelo qual o domínio parece "de fachada" (ou null). */
  readonly throwawayReason: string | null;
  /** Mensagem de envio em massa (newsletter/marketing). */
  readonly isBulk: boolean;
  /** Algum indício forte de que o remetente não é quem diz ser. */
  readonly isSuspicious: boolean;
}

function looksRandom(label: string): boolean {
  const vowels = (label.match(/[aeiouy]/g) ?? []).length;
  const letters = (label.match(/[a-z]/g) ?? []).length;
  return letters >= 4 && vowels / letters < 0.2;
}

/** Heurística para domínios criados em série/descartáveis. */
export function throwawayDomainReason(host: string): string | null {
  const labels = (host ?? '').toLowerCase().split('.');
  if (labels.length < 2) return null;
  const tld = labels[labels.length - 1] ?? '';
  if (ABUSED_TLDS.has(tld)) return `o final «.${tld}» é muito usado em golpes e spam`;

  const reg = registrableDomain(host);
  const regName = reg.split('.')[0] ?? '';
  const subdomains = labels.slice(0, labels.length - reg.split('.').length);
  for (const label of subdomains) {
    if (label.length < 3 || COMMON_SUBDOMAIN.test(label) || label.startsWith('xn--')) continue;
    if ((/[a-z]/.test(label) && /\d/.test(label)) || looksRandom(label)) {
      return `o subdomínio «${label}» parece gerado automaticamente`;
    }
  }
  if (!regName.startsWith('xn--') && (looksRandom(regName) || /^[a-z]{4,}\d{1,2}$/.test(regName))) {
    return `o nome «${regName}» parece criado em série / aleatório`;
  }
  return null;
}

function matchBrand(email: ParsedEmail): BrandMatch | null {
  const identity = `${email.from.name} ${email.from.address.split('@')[0] ?? ''}`.replace(/[_.+-]+/g, ' ');
  const domain = email.from.domain;
  const org = registrableDomain(domain);
  const brand = BRANDS.find((b) => b.pattern.test(identity));
  if (!brand) return null;
  const official = brand.officialDomains.some(
    (d) => org === registrableDomain(d) || domain === d || domain.endsWith('.' + d),
  );
  if (official) return { kind: 'official', brand };
  const compact = domain.replace(/[^a-z0-9.]/g, '');
  return brand.domainTokens.some((t) => compact.includes(t))
    ? { kind: 'related', brand }
    : { kind: 'unrelated', brand };
}

const DOMAIN_IN_TEXT = /([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|gov|edu|br|io|co)(?:\.br)?)/i;

export function buildSenderProfile(email: ParsedEmail): SenderProfile {
  const domain = email.from.domain;
  const organization = registrableDomain(domain);
  const named = DOMAIN_IN_TEXT.exec(email.from.name)?.[1] ?? null;
  const displayNameDomain = named && domain && registrableDomain(named) !== organization ? named : null;
  const brand = matchBrand(email);
  const throwawayReason = throwawayDomainReason(domain);
  const isBulk =
    !!getHeader(email.headers, 'list-unsubscribe') ||
    /^(bulk|list|junk)$/i.test(getHeader(email.headers, 'precedence').trim());
  return {
    domain,
    organization,
    brand,
    displayNameDomain,
    throwawayReason,
    isBulk,
    isSuspicious: (brand !== null && brand.kind !== 'official') || !!displayNameDomain || !!throwawayReason,
  };
}
