import {
  concatBytes,
  decodeBase64,
  decodePercent,
  decodeQuotedPrintable,
  type BinaryString,
} from '../encoding/bytes.js';
import { binaryToText, decodeBytes } from '../encoding/charset.js';

export interface RawHeader {
  /** Nome em minúsculas, ex.: "content-type". */
  readonly name: string;
  /** Valor bruto já "desdobrado" (linhas de continuação unidas). */
  readonly value: BinaryString;
}

/** Lê o bloco de cabeçalhos (RFC 5322), unindo linhas de continuação. */
export function parseHeaderBlock(block: BinaryString): RawHeader[] {
  const out: { name: string; value: string }[] = [];
  const lines = block.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (index === 0 && /^From\s/.test(line)) return; // separador mbox
    const last = out[out.length - 1];
    if (/^[ \t]/.test(line) && last) {
      last.value += ' ' + line.trim();
      return;
    }
    const colon = line.indexOf(':');
    if (colon <= 0) return;
    out.push({ name: line.slice(0, colon).trim().toLowerCase(), value: line.slice(colon + 1).trim() });
  });
  return out;
}

export function getHeader(headers: readonly RawHeader[], name: string): string {
  return headers.find((h) => h.name === name)?.value ?? '';
}

export function getHeaders(headers: readonly RawHeader[], name: string): string[] {
  return headers.filter((h) => h.name === name).map((h) => h.value);
}

const ENCODED_WORD = /=\?([^?\s]+)\?([bBqQ])\?([^?\s]*)\?=/g;
const ADJACENT_ENCODED_WORDS = /(=\?[^?\s]+\?[bBqQ]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[bBqQ]\?)/g;

/** Decodifica "encoded-words" (RFC 2047), ex.: `=?UTF-8?B?U2V1cyBhbsO6bmNpb3M=?=`. */
export function decodeHeaderValue(value: BinaryString): string {
  const text = binaryToText(value ?? '').replace(ADJACENT_ENCODED_WORDS, '$1');
  return text.replace(ENCODED_WORD, (match, charset: string, encoding: string, payload: string) => {
    const cs = charset.split('*')[0];
    const bytes =
      encoding.toLowerCase() === 'b'
        ? decodeBase64(payload)
        : decodeQuotedPrintable(payload.replace(/_/g, ' '));
    return bytes.length || !payload ? decodeBytes(bytes, cs) : match;
  });
}

export interface StructuredHeader {
  /** Valor principal em minúsculas, ex.: "text/html" ou "attachment". */
  readonly value: string;
  readonly params: Readonly<Record<string, string>>;
}

function splitParams(value: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quoted = false;
  for (const ch of value) {
    if (ch === '"') quoted = !quoted;
    if (ch === ';' && !quoted) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

/**
 * Lê cabeçalhos com parâmetros (Content-Type, Content-Disposition), incluindo
 * parâmetros divididos/codificados da RFC 2231 (`filename*0*=utf-8''...`).
 */
export function parseStructuredHeader(raw: string): StructuredHeader {
  const [main = '', ...rest] = splitParams(raw);
  const plain: Record<string, string> = {};
  for (const part of rest) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    let val = part.slice(eq + 1).trim();
    if (val.length >= 2 && val.startsWith('"') && val.endsWith('"'))
      val = val.slice(1, -1).replace(/\\(.)/g, '$1');
    plain[key] = val;
  }

  const params: Record<string, string> = {};
  const continuations: Record<string, { index: number; encoded: boolean; value: string }[]> = {};
  for (const [key, val] of Object.entries(plain)) {
    const m = /^([^*]+)\*(\d+)?(\*)?$/.exec(key);
    if (!m) {
      if (!(key in params)) params[key] = val;
      continue;
    }
    const name = m[1] as string;
    (continuations[name] ??= []).push({
      index: Number(m[2] ?? 0),
      encoded: m[3] === '*' || m[2] === undefined,
      value: val,
    });
  }
  for (const [name, pieces] of Object.entries(continuations)) {
    pieces.sort((a, b) => a.index - b.index);
    let charset = 'utf-8';
    const chunks = pieces.map((piece, i) => {
      if (!piece.encoded) return new TextEncoder().encode(piece.value);
      let v = piece.value;
      if (i === 0) {
        const m = /^([^']*)'[^']*'(.*)$/.exec(v);
        if (m) {
          charset = m[1] || 'utf-8';
          v = m[2] ?? '';
        }
      }
      return decodePercent(v);
    });
    params[name] = decodeBytes(concatBytes(chunks), charset);
  }
  return { value: main.trim().toLowerCase(), params };
}
