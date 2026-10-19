import { bytesToBase64, bytesToBinary } from './encoding/bytes.js';
import { decodeBodyText } from './encoding/charset.js';
import { inspectDomain } from './domain/domain.js';
import { EMPTY_ADDRESS, parseAddress, parseAddressList } from './mime/address.js';
import { decodeHeaderValue, getHeader } from './mime/headers.js';
import { extractLinks, htmlToText } from './mime/html.js';
import {
  decodePartBody,
  parseMimePart,
  splitHeaderAndBody,
  walkLeaves,
  type MimePart,
} from './mime/structure.js';
import type { DateSource, EmailAttachment, ParsedEmail } from './types.js';

const MAX_INLINE_IMAGE_BYTES = 3_000_000;
const EMAIL_MARKER_HEADERS = ['from', 'subject', 'date', 'received', 'message-id'] as const;

interface BodyParts {
  texts: string[];
  htmls: string[];
  attachments: EmailAttachment[];
  inlineImages: Map<string, string>;
}

function collectBodyParts(root: MimePart): BodyParts {
  const acc: BodyParts = { texts: [], htmls: [], attachments: [], inlineImages: new Map() };
  for (const part of walkLeaves(root)) {
    const isAttachment = part.disposition === 'attachment';
    const fileName = decodeHeaderValue(part.dispositionParams.filename ?? part.params.name ?? '');
    const contentId = getHeader(part.headers, 'content-id').replace(/^\s*<|>\s*$/g, '');

    if ((part.contentType === 'text/plain' || part.contentType === 'text/html') && !isAttachment) {
      const text = decodeBodyText(decodePartBody(part), part.params.charset);
      (part.contentType === 'text/html' ? acc.htmls : acc.texts).push(text);
    } else if (part.contentType.startsWith('image/') && contentId && !isAttachment) {
      const bytes = decodePartBody(part);
      if (bytes.length <= MAX_INLINE_IMAGE_BYTES) {
        acc.inlineImages.set(contentId, `data:${part.contentType};base64,${bytesToBase64(bytes)}`);
      }
    } else {
      acc.attachments.push({
        name: fileName || '(sem nome)',
        mimeType: part.contentType,
        size: decodePartBody(part).length,
      });
    }
  }
  return acc;
}

/** Troca referências `cid:` pelas imagens embutidas, para exibição offline. */
function inlineContentIds(html: string, images: Map<string, string>): string {
  if (!images.size) return html;
  return html.replace(/cid:([^"'\s>)]+)/gi, (match, id: string) => {
    let decoded = id;
    try {
      decoded = decodeURIComponent(id);
    } catch {
      /* mantém o id original */
    }
    return images.get(id) ?? images.get(decoded) ?? match;
  });
}

/** Arquivos Maildir começam com o timestamp de entrega: `1784721847.M380488P4287...`. */
function dateFromFileName(fileName: string): Date | null {
  const m = /^(\d{9,10})[._]/.exec(fileName);
  return m ? new Date(Number(m[1]) * 1000) : null;
}

function resolveDate(dateRaw: string, fileName: string): { date: Date | null; source: DateSource } {
  const fromHeader = dateRaw ? new Date(dateRaw) : null;
  if (fromHeader && !Number.isNaN(fromHeader.getTime())) return { date: fromHeader, source: 'header' };
  const fromFile = dateFromFileName(fileName);
  return fromFile ? { date: fromFile, source: 'filename' } : { date: null, source: 'none' };
}

/**
 * Versão do leitor de e-mails. Aumente quando a leitura mudar (novos campos, correções): as
 * leituras guardadas no navegador com versão antiga são refeitas (PLT-03).
 */
export const PARSER_VERSION = 2;

/**
 * Lê um e-mail bruto (RFC 5322 / MIME) e devolve uma estrutura legível.
 * Função pura: não faz rede, não guarda estado e não avalia risco.
 */
export function parseEmail(bytes: Uint8Array, fileName: string): ParsedEmail {
  const bin = bytesToBinary(bytes);
  const root = parseMimePart(bin);
  const h = root.headers;
  const header = (name: string) => getHeader(h, name);

  const from = parseAddressList(header('from'))[0] ?? EMPTY_ADDRESS;
  const dateRaw = header('date');
  const { date, source } = resolveDate(dateRaw, fileName);
  const parts = collectBodyParts(root);
  const html = inlineContentIds(parts.htmls.join('\n'), parts.inlineImages);
  const plain = parts.texts.join('\n').trim();
  const { links, remoteImageCount, trackingPixelCount } = extractLinks(html, parts.texts.join('\n'));

  return {
    fileName,
    size: bytes.length,
    looksLikeEmail: EMAIL_MARKER_HEADERS.some((name) => header(name) !== ''),
    headers: h,
    rawHeaderBlock: splitHeaderAndBody(bin)[0],
    subject: decodeHeaderValue(header('subject')).trim() || '(sem assunto)',
    from,
    fromDomain: inspectDomain(from.domain),
    to: parseAddressList(header('to')),
    cc: parseAddressList(header('cc')),
    replyTo: parseAddressList(header('reply-to')),
    returnPath: parseAddress(decodeHeaderValue(header('return-path'))),
    deliveredTo: decodeHeaderValue(header('delivered-to')),
    messageId: decodeHeaderValue(header('message-id')),
    date,
    dateSource: source,
    dateRaw,
    html,
    text: plain || (html ? htmlToText(html) : ''),
    textDerivedFromHtml: !plain && !!html,
    attachments: parts.attachments,
    inlineImageCount: parts.inlineImages.size,
    links,
    remoteImageCount,
    trackingPixelCount,
  };
}
