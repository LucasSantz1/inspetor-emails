/**
 * Utilidades de baixo nível para lidar com bytes de e-mail.
 *
 * O e-mail bruto é tratado como uma "string binária" (cada caractere = 1 byte, 0–255).
 * Isso preserva os bytes originais até o momento em que conhecemos o charset correto
 * de cada parte, evitando decodificações erradas ("Ã©" no lugar de "é").
 */

export type BinaryString = string;

const CHUNK = 0x2000;

export function bytesToBinary(bytes: Uint8Array): BinaryString {
  let out = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return out;
}

export function binaryToBytes(bin: BinaryString): Uint8Array {
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
  return out;
}

export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

const HEX2 = /^[0-9A-Fa-f]{2}$/;

/** Decodifica sequências `=XX` (quoted-printable e encoded-words "Q"). */
export function decodeQuotedPrintable(bin: BinaryString): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < bin.length; i++) {
    const ch = bin[i];
    const hex = bin.substring(i + 1, i + 3);
    if (ch === '=' && HEX2.test(hex)) {
      out.push(parseInt(hex, 16));
      i += 2;
    } else {
      out.push(bin.charCodeAt(i) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/** Corpo quoted-printable: remove as quebras "soft" (`=` no fim da linha) antes de decodificar. */
export function decodeQuotedPrintableBody(bin: BinaryString): Uint8Array {
  return decodeQuotedPrintable(bin.replace(/=[ \t]*\r?\n/g, ''));
}

/** Decodifica base64 tolerando espaços, quebras de linha e padding ausente. */
export function decodeBase64(bin: BinaryString): Uint8Array {
  let s = bin.replace(/[^A-Za-z0-9+/]/g, '');
  if (s.length % 4 === 1) s = s.slice(0, -1);
  while (s.length % 4 !== 0) s += '=';
  try {
    return binaryToBytes(atob(s));
  } catch {
    return new Uint8Array(0);
  }
}

/** Decodifica `%XX` (parâmetros RFC 2231). */
export function decodePercent(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const hex = s.substring(i + 1, i + 3);
    if (s[i] === '%' && HEX2.test(hex)) {
      out.push(parseInt(hex, 16));
      i += 2;
    } else {
      out.push(s.charCodeAt(i) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

export function bytesToBase64(bytes: Uint8Array): string {
  return btoa(bytesToBinary(bytes));
}
