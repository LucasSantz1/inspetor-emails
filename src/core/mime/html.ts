import { hostOf, inspectDomain, isIpAddress, registrableDomain } from '../domain/domain.js';
import type { EmailLink, LinkFlag } from '../types.js';

/**
 * Funções que dependem de `DOMParser` (disponível no navegador e no jsdom dos testes).
 * Documentos criados por DOMParser são "inertes": não executam scripts nem carregam imagens.
 */

function parseHtml(html: string): Document | null {
  if (typeof DOMParser === 'undefined') return null;
  try {
    return new DOMParser().parseFromString(html, 'text/html');
  } catch {
    return null;
  }
}

export function htmlToText(html: string): string {
  let s = html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6]|li|table)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  const doc = parseHtml('<body>' + s);
  if (doc) s = doc.body.textContent ?? s;
  return s
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const URL_SHORTENERS: ReadonlySet<string> = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
  'tiny.cc',
  'buff.ly',
  'rebrand.ly',
  'bit.do',
  't.ly',
  'lnkd.in',
  'encr.pw',
  'abre.ai',
  'encurtador.com.br',
]);

/** Hospedagens genéricas (sem identidade de empresa) muito usadas para páginas e arquivos de golpe. */
export const GENERIC_HOSTING: readonly RegExp[] = [
  /\.host\.secureserver\.net$/,
  /^ec2-[\w-]+\.[\w-]+\.compute\.amazonaws\.com$/,
  /\.s3[.-][a-z0-9.-]*amazonaws\.com$/,
  /(^|\.)filesusr\.com$/,
  /\.(pages\.dev|workers\.dev|r2\.dev|web\.app|firebaseapp\.com|netlify\.app|vercel\.app|glitch\.me|herokuapp\.com|weebly\.com|wixsite\.com|000webhostapp\.com|blob\.core\.windows\.net)$/,
];

const LOOKS_LIKE_URL = /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i;
const MAX_LINKS = 300;

function linkFlags(text: string, host: string): LinkFlag[] {
  const flags: LinkFlag[] = [];
  if (!host) return flags;
  const info = inspectDomain(host);
  if (isIpAddress(host)) flags.push('ip');
  if (URL_SHORTENERS.has(registrableDomain(host))) flags.push('shortener');
  if (GENERIC_HOSTING.some((re) => re.test(host))) flags.push('generic-host');
  if (info.isMixedScript) flags.push('mixed-script');
  else if (info.isIdn) flags.push('idn');
  // Texto curto e sem espaço antes da regex: e-mails maliciosos não travam a aba.
  if (text.length <= 300 && !/\s/.test(text) && LOOKS_LIKE_URL.test(text)) {
    const textHost = hostOf(/^https?:/i.test(text) ? text : 'http://' + text);
    if (textHost && registrableDomain(textHost) !== registrableDomain(host)) flags.push('text-mismatch');
  }
  return flags;
}

/** Monta um link com os mesmos alertas dos links do corpo (usado para QR Codes). */
export function buildLink(href: string, text = ''): EmailLink {
  const isWeb = /^https?:/i.test(href);
  const host = isWeb ? hostOf(href) : '';
  return { href, text, host, isWeb, flags: isWeb ? linkFlags(text, host) : [] };
}

export interface ExtractedLinks {
  readonly links: EmailLink[];
  readonly remoteImageCount: number;
  readonly trackingPixelCount: number;
}

export function extractLinks(html: string, plainText: string): ExtractedLinks {
  const raw: { href: string; text: string }[] = [];
  let remoteImageCount = 0;
  let trackingPixelCount = 0;

  const doc = html ? parseHtml(html) : null;
  if (doc) {
    doc.querySelectorAll('a[href]').forEach((a) => {
      const href = (a.getAttribute('href') ?? '').trim();
      if (href && !href.startsWith('#'))
        raw.push({ href, text: (a.textContent ?? '').replace(/\s+/g, ' ').trim() });
    });
    doc.querySelectorAll('img').forEach((img) => {
      const src = (img.getAttribute('src') ?? '').trim();
      if (!/^https?:/i.test(src)) return;
      remoteImageCount++;
      const w = (img.getAttribute('width') ?? '').trim();
      const h = (img.getAttribute('height') ?? '').trim();
      if (/^[01](px)?$/.test(w) || /^[01](px)?$/.test(h)) trackingPixelCount++;
    });
  }
  if (!raw.length && plainText) {
    for (const url of plainText.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? []) raw.push({ href: url, text: '' });
  }

  const seen = new Set<string>();
  const links: EmailLink[] = [];
  for (const { href, text } of raw) {
    const key = href + '|' + text;
    if (seen.has(key)) continue;
    seen.add(key);
    const isWeb = /^https?:/i.test(href);
    const host = isWeb ? hostOf(href) : '';
    links.push({ href, text, host, isWeb, flags: isWeb ? linkFlags(text, host) : [] });
    if (links.length >= MAX_LINKS) break;
  }
  return { links, remoteImageCount, trackingPixelCount };
}
