import { bytesToBinary, binaryToBytes } from '../../src/core/encoding/bytes.js';
import type { RawHeader } from '../../src/core/mime/headers.js';
import { parseMimePart, type MimePart } from '../../src/core/mime/structure.js';

const KEEP_INLINE_TYPES = /^(text\/(plain|html)|message\/delivery-status)$/;

function serializeHeaders(headers: readonly RawHeader[], extra: string[] = []): string {
  return [...headers.map((h) => `${h.name}: ${h.value}`), ...extra].join('\r\n');
}

function serialize(part: MimePart, budget: { left: number }): string {
  if (part.children) {
    const boundary = part.params.boundary as string;
    const children = part.children.map((c) => `--${boundary}\r\n${serialize(c, budget)}`).join('\r\n');
    return `${serializeHeaders(part.headers)}\r\n\r\n${children}\r\n--${boundary}--\r\n`;
  }
  const isText = KEEP_INLINE_TYPES.test(part.contentType) && part.disposition !== 'attachment';
  if (isText && part.body.length <= budget.left) {
    budget.left -= part.body.length;
    return `${serializeHeaders(part.headers)}\r\n\r\n${part.body}`;
  }
  // Anexo (ou texto enorme): mantém os cabeçalhos — nome, tipo — e remove o conteúdo.
  return `${serializeHeaders(part.headers, [`x-inspetor-omitido: ${part.body.length} bytes`])}\r\n\r\n`;
}

/**
 * Reduz uma mensagem grande removendo o conteúdo dos anexos, mas preservando a estrutura,
 * cabeçalhos, textos e nomes de arquivos — o suficiente para leitura e análise de risco.
 */
export function trimLargeMessage(source: Buffer, maxBytes: number): Buffer {
  const root = parseMimePart(bytesToBinary(new Uint8Array(source)));
  const out = serialize(root, { left: Math.floor(maxBytes * 0.9) });
  return Buffer.from(binaryToBytes(out));
}
