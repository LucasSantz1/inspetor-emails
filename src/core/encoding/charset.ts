import { binaryToBytes, type BinaryString } from './bytes.js';

const LATIN1_LABELS = /^(us-ascii|ascii|iso-8859-1|iso8859-1|latin1|windows-1252|cp1252)$/;

function cleanLabel(charset: string | undefined): string {
  const label = String(charset ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase();
  return label === 'utf8' ? 'utf-8' : label;
}

function tryDecode(bytes: Uint8Array, label: string, fatal = false): string | null {
  try {
    return new TextDecoder(label, { fatal }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Decodifica bytes usando o charset declarado, com fallbacks seguros.
 * Nunca lança exceção: no pior caso devolve a leitura em windows-1252.
 */
export function decodeBytes(bytes: Uint8Array, charset?: string): string {
  const label = cleanLabel(charset) || 'utf-8';
  return (
    tryDecode(bytes, label, label === 'utf-8') ??
    tryDecode(bytes, 'windows-1252') ??
    Array.from(bytes, (b) => String.fromCharCode(b)).join('')
  );
}

/**
 * Para o corpo das mensagens: muitos remetentes declaram "us-ascii" ou "iso-8859-1"
 * mas enviam UTF-8. Se os bytes forem UTF-8 válido, preferimos UTF-8.
 */
export function decodeBodyText(bytes: Uint8Array, charset?: string): string {
  const label = cleanLabel(charset);
  const hasHighBytes = bytes.some((b) => b > 0x7f);
  if (hasHighBytes && (!label || LATIN1_LABELS.test(label))) {
    const utf8 = tryDecode(bytes, 'utf-8', true);
    if (utf8 !== null) return utf8;
  }
  return decodeBytes(bytes, label);
}

/** Cabeçalhos com bytes 8-bit crus (fora do padrão, mas comum): tenta UTF-8 e cai para windows-1252. */
export function binaryToText(bin: BinaryString): string {
  if (!/[\x80-\xff]/.test(bin)) return bin;
  const bytes = binaryToBytes(bin);
  return tryDecode(bytes, 'utf-8', true) ?? decodeBytes(bytes, 'windows-1252');
}
