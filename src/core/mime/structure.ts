import {
  binaryToBytes,
  decodeBase64,
  decodeQuotedPrintableBody,
  type BinaryString,
} from '../encoding/bytes.js';
import { getHeader, parseHeaderBlock, parseStructuredHeader, type RawHeader } from './headers.js';

const MAX_DEPTH = 12;
/** Teto de partes por multipart: um e-mail com milhares de partes vazias não trava a leitura. */
const MAX_PARTS = 500;

export interface MimePart {
  readonly headers: RawHeader[];
  readonly contentType: string;
  readonly params: Readonly<Record<string, string>>;
  readonly disposition: string;
  readonly dispositionParams: Readonly<Record<string, string>>;
  readonly transferEncoding: string;
  readonly body: BinaryString;
  readonly children: MimePart[] | null;
}

/** Separa cabeçalho e corpo na primeira linha em branco. */
export function splitHeaderAndBody(bin: BinaryString): [BinaryString, BinaryString] {
  const m = /\r?\n\r?\n/.exec(bin);
  if (!m) return [bin, ''];
  return [bin.slice(0, m.index), bin.slice(m.index + m[0].length)];
}

function splitMultipart(body: BinaryString, boundary: string): BinaryString[] {
  const delimiter = '--' + boundary;
  const parts: BinaryString[] = [];
  let current: string[] | null = null;
  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith(delimiter)) {
      const rest = line.slice(delimiter.length).trim();
      if (rest === '--') {
        if (current) parts.push(current.join('\n'));
        current = null;
        break;
      }
      if (rest === '') {
        if (current) parts.push(current.join('\n'));
        if (parts.length >= MAX_PARTS) {
          current = null;
          break;
        }
        current = [];
        continue;
      }
    }
    current?.push(line);
  }
  if (current) parts.push(current.join('\n'));
  return parts;
}

export function parseMimePart(bin: BinaryString, depth = 0): MimePart {
  const [head, body] = splitHeaderAndBody(bin);
  const headers = parseHeaderBlock(head);
  const ct = parseStructuredHeader(getHeader(headers, 'content-type') || 'text/plain');
  const cd = parseStructuredHeader(getHeader(headers, 'content-disposition'));
  const contentType = ct.value || 'text/plain';
  const boundary = ct.params.boundary;
  const children =
    contentType.startsWith('multipart/') && boundary && depth < MAX_DEPTH
      ? splitMultipart(body, boundary).map((p) => parseMimePart(p, depth + 1))
      : null;
  return {
    headers,
    contentType,
    params: ct.params,
    disposition: cd.value,
    dispositionParams: cd.params,
    transferEncoding: (getHeader(headers, 'content-transfer-encoding') || '7bit').trim().toLowerCase(),
    body,
    children,
  };
}

/** Bytes do corpo já sem a codificação de transporte (base64 / quoted-printable). */
export function decodePartBody(part: MimePart): Uint8Array {
  switch (part.transferEncoding) {
    case 'base64':
      return decodeBase64(part.body);
    case 'quoted-printable':
      return decodeQuotedPrintableBody(part.body);
    default:
      return binaryToBytes(part.body);
  }
}

/** Percorre a árvore MIME entregando apenas as folhas (partes sem filhos). */
export function* walkLeaves(part: MimePart): Generator<MimePart> {
  if (part.children) {
    for (const child of part.children) yield* walkLeaves(child);
  } else {
    yield part;
  }
}
