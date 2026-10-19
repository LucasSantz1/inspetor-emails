import { decodeHeaderValue } from './headers.js';

export interface EmailAddress {
  readonly name: string;
  readonly address: string;
  /** Domínio em minúsculas (forma ASCII, como nos cabeçalhos). */
  readonly domain: string;
}

export const EMPTY_ADDRESS: EmailAddress = { name: '', address: '', domain: '' };

/** Divide uma lista de endereços respeitando aspas e `<...>`. */
function splitAddressList(value: string): string[] {
  const out: string[] = [];
  let current = '';
  let quoted = false;
  let angle = 0;
  for (const ch of value) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '<') angle++;
    else if (!quoted && ch === '>') angle = Math.max(0, angle - 1);
    if (ch === ',' && !quoted && angle === 0) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) out.push(current);
  return out.map((s) => s.trim()).filter(Boolean);
}

export function parseAddress(raw: string): EmailAddress {
  const value = (raw ?? '').trim();
  const m = /^(.*?)<\s*([^<>]*?)\s*>\s*$/.exec(value);
  let name = '';
  let address: string;
  if (m) {
    name = (m[1] ?? '').trim().replace(/^"|"$/g, '').replace(/\\(.)/g, '$1').trim();
    address = (m[2] ?? '').trim();
  } else {
    address = value
      .replace(/\(.*?\)/g, '')
      .replace(/^"|"$/g, '')
      .trim();
  }
  const at = address.lastIndexOf('@');
  return { name, address, domain: at >= 0 ? address.slice(at + 1).toLowerCase() : '' };
}

export function parseAddressList(rawHeader: string): EmailAddress[] {
  return splitAddressList(rawHeader ?? '').map((part) => parseAddress(decodeHeaderValue(part)));
}

export function formatAddress(a: EmailAddress): string {
  return a.name ? `${a.name} <${a.address}>` : a.address;
}
