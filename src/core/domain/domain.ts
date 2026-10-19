import { hostToUnicode } from './punycode.js';

/** Segundos níveis usados sob ccTLDs (ex.: `.com.br`, `.gov.br`). */
const SECOND_LEVEL = new Set([
  'com',
  'net',
  'org',
  'gov',
  'edu',
  'mil',
  'co',
  'ac',
  'adm',
  'adv',
  'eco',
  'ind',
  'inf',
  'tur',
  'art',
  'blog',
  'imb',
  'jus',
  'leg',
  'mus',
  'ong',
  'srv',
  'tv',
  'eti',
  'nom',
  'psi',
  'med',
  'eng',
  'arq',
]);

/** Domínio registrável aproximado: `mail.exemplo.com.br` → `exemplo.com.br`. */
export function registrableDomain(host: string): string {
  const d = (host ?? '').toLowerCase().replace(/\.$/, '');
  const labels = d.split('.');
  if (labels.length <= 2) return d;
  const tld = labels[labels.length - 1] ?? '';
  const sld = labels[labels.length - 2] ?? '';
  return tld.length === 2 && SECOND_LEVEL.has(sld) ? labels.slice(-3).join('.') : labels.slice(-2).join('.');
}

export function isSameOrganization(a: string, b: string): boolean {
  return !!a && !!b && registrableDomain(a) === registrableDomain(b);
}

const SCRIPTS: ReadonlyArray<readonly [regex: RegExp, label: string]> = [
  [/\p{Script=Cyrillic}/u, 'cirílico'],
  [/\p{Script=Greek}/u, 'grego'],
  [/\p{Script=Armenian}/u, 'armênio'],
  [/\p{Script=Hebrew}/u, 'hebraico'],
  [/\p{Script=Arabic}/u, 'árabe'],
  [/\p{Script=Han}/u, 'chinês'],
  [/\p{Script=Hiragana}|\p{Script=Katakana}/u, 'japonês'],
  [/\p{Script=Hangul}/u, 'coreano'],
  [/\p{Script=Thai}/u, 'tailandês'],
  [/\p{Script=Devanagari}/u, 'devanágari'],
];
const LATIN = /\p{Script=Latin}/u;

export interface DomainInfo {
  /** Como aparece nos cabeçalhos (pode estar em punycode). */
  readonly ascii: string;
  /** Forma legível para pessoas. */
  readonly unicode: string;
  /** Domínio internacionalizado (punycode ou caracteres não ASCII). */
  readonly isIdn: boolean;
  /** Algum rótulo mistura latino com outro alfabeto (técnica de imitação visual). */
  readonly isMixedScript: boolean;
  /** Algum rótulo usa só alfabeto não latino. */
  readonly isNonLatin: boolean;
  readonly scripts: readonly string[];
}

export function inspectDomain(host: string): DomainInfo {
  const ascii = (host ?? '').toLowerCase();
  const unicode = hostToUnicode(ascii);
  const scripts = new Set<string>();
  let isMixedScript = false;
  let isNonLatin = false;
  for (const label of unicode.split('.')) {
    const found = SCRIPTS.filter(([re]) => re.test(label));
    found.forEach(([, name]) => scripts.add(name));
    if (!found.length) continue;
    if (LATIN.test(label)) isMixedScript = true;
    else isNonLatin = true;
  }
  return {
    ascii,
    unicode,
    isIdn: /(^|\.)xn--/.test(ascii) || /[^\p{ASCII}]/u.test(ascii),
    isMixedScript,
    isNonLatin,
    scripts: [...scripts],
  };
}

export function isIpAddress(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\[[0-9a-f:]+\]$/i.test(host);
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}
