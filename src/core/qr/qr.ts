/**
 * QR Codes em e-mails (SEG-08): separa as imagens do e-mail para leitura e interpreta o conteúdo
 * lido (endereço web ou Pix). A decodificação da imagem fica fora do motor (precisa do navegador);
 * aqui tudo é puro.
 */
import { bytesToBinary } from '../encoding/bytes.js';
import { decodeHeaderValue, getHeader } from '../mime/headers.js';
import { buildLink } from '../mime/html.js';
import { decodePartBody, parseMimePart, walkLeaves } from '../mime/structure.js';
import type { ExtractedImage, PixInfo, QrCode } from '../types.js';

/** Imagens menores que isso não comportam um QR legível (pixels de rastreio, ícones). */
export const MIN_QR_IMAGE_BYTES = 200;
export const MAX_QR_IMAGE_BYTES = 5_000_000;
export const MAX_QR_IMAGES = 8;

const DECODABLE = /^image\/(png|jpe?g|gif|webp|bmp)$/i;

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64.replace(/\s+/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Imagens do e-mail que podem ter QR Code: anexos, embutidas (cid) e `data:` no HTML. */
export function extractImages(raw: Uint8Array): ExtractedImage[] {
  const out: ExtractedImage[] = [];
  const root = parseMimePart(bytesToBinary(raw));
  const fits = (bytes: Uint8Array) =>
    bytes.length >= MIN_QR_IMAGE_BYTES && bytes.length <= MAX_QR_IMAGE_BYTES;
  for (const part of walkLeaves(root)) {
    if (out.length >= MAX_QR_IMAGES) break;
    const type = part.contentType.toLowerCase();
    if (DECODABLE.test(type)) {
      const bytes = decodePartBody(part);
      if (!fits(bytes)) continue;
      const name =
        decodeHeaderValue(part.dispositionParams.filename ?? part.params.name ?? '') ||
        getHeader(part.headers, 'content-id').replace(/^\s*<|>\s*$/g, '') ||
        'imagem';
      out.push({ name, mimeType: type, bytes });
    } else if (type === 'text/html') {
      const html = new TextDecoder().decode(decodePartBody(part));
      for (const m of html.matchAll(/data:(image\/(?:png|jpe?g|gif|webp|bmp));base64,([a-z0-9+/=\s]+)/gi)) {
        if (out.length >= MAX_QR_IMAGES) break;
        const bytes = base64ToBytes(m[2]!);
        if (bytes && fits(bytes))
          out.push({ name: 'imagem no corpo do e-mail', mimeType: m[1]!.toLowerCase(), bytes });
      }
    }
  }
  return out;
}

/** Lê os campos TLV (id de 2 dígitos + tamanho de 2 dígitos) do padrão EMV usado no Pix. */
function readTlv(text: string): Map<string, string> {
  const fields = new Map<string, string>();
  let i = 0;
  while (i + 4 <= text.length) {
    const id = text.slice(i, i + 2);
    const len = Number(text.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(id) || Number.isNaN(len) || i + 4 + len > text.length) break;
    fields.set(id, text.slice(i + 4, i + 4 + len));
    i += 4 + len;
  }
  return fields;
}

/** Interpreta um "Pix copia e cola" (BR Code). Devolve null se não for Pix. */
export function parsePix(text: string): PixInfo | null {
  const t = text.trim();
  if (!t.startsWith('000201')) return null;
  const top = readTlv(t);
  let key: string | null = null;
  let url: string | null = null;
  let isPix = false;
  for (let id = 26; id <= 51; id++) {
    const account = top.get(String(id));
    if (!account) continue;
    const sub = readTlv(account);
    if ((sub.get('00') ?? '').toLowerCase() !== 'br.gov.bcb.pix') continue;
    isPix = true;
    key = sub.get('01') ?? key;
    url = sub.get('25') ?? url;
  }
  if (!isPix) return null;
  return {
    key,
    name: top.get('59')?.trim() || null,
    city: top.get('60')?.trim() || null,
    amount: top.get('54') ?? null,
    url: url ? (/^https?:\/\//i.test(url) ? url : `https://${url}`) : null,
  };
}

/** Transforma o texto lido de um QR Code no que o motor entende. */
export function qrFromText(text: string, source: string): QrCode {
  const clean = text.trim().slice(0, 2000);
  const pix = parsePix(clean);
  const href =
    pix?.url ??
    (/^https?:\/\/\S+$/i.test(clean) ? clean : /^www\.\S+$/i.test(clean) ? `https://${clean}` : null);
  return { text: clean, source, link: href ? buildLink(href) : null, pix };
}
