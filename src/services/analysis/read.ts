/**
 * Leitura de uma mensagem: MIME e, se houver imagens, os QR Codes (SEG-08). Roda no Web Worker
 * de análise (PLT-10) e, como plano B, na própria página.
 */
import { extractImages, parseEmail, qrFromText, type ParsedEmail } from '@/core';
import type { QrDecoder } from '../qr-decoder';

/** Lê os QR Codes das imagens e guarda junto da leitura. Falha não impede a análise. */
export async function withQrCodes(
  parsed: ParsedEmail,
  raw: Uint8Array,
  decoder: QrDecoder,
): Promise<ParsedEmail> {
  if (!parsed.attachments.length && !parsed.inlineImageCount && !/data:image\//i.test(parsed.html))
    return parsed;
  try {
    const images = extractImages(raw);
    if (!images.length) return parsed;
    const decoded = await decoder(images);
    return decoded.length ? { ...parsed, qrCodes: decoded.map((d) => qrFromText(d.text, d.source)) } : parsed;
  } catch {
    return parsed;
  }
}

export async function readMessage(
  raw: Uint8Array,
  fileName: string,
  decoder: QrDecoder | null,
): Promise<ParsedEmail> {
  const parsed = parseEmail(raw, fileName);
  return decoder ? withQrCodes(parsed, raw, decoder) : parsed;
}
