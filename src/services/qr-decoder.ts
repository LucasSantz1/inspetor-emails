/**
 * Leitura de QR Codes nas imagens do e-mail (SEG-08), no navegador.
 *
 * Roda só para mensagens novas (a leitura fica guardada, PLT-03). A imagem nunca é exibida nem
 * enviada a lugar nenhum: vira pixels num canvas fora da tela e o jsQR procura o código. Imagens
 * grandes são reduzidas antes. Qualquer falha devolve "nenhum QR": a análise segue normal.
 */
import type { ExtractedImage } from '@/core';

export interface DecodedQr {
  readonly text: string;
  readonly source: string;
}

export type QrDecoder = (images: readonly ExtractedImage[]) => Promise<DecodedQr[]>;

/** Acima disso a imagem nem é decodificada (bomba de descompressão: arquivo pequeno, imagem gigante). */
export const MAX_PIXELS = 25_000_000;

/**
 * Largura e altura lidas do cabeçalho do arquivo, sem decodificar a imagem (PNG, GIF, JPEG, BMP).
 * null quando o formato não é reconhecido.
 */
export function imageDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = bytes.length;
  if (n >= 24 && v.getUint32(0) === 0x89504e47) return { width: v.getUint32(16), height: v.getUint32(20) };
  if (n >= 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46)
    return { width: v.getUint16(6, true), height: v.getUint16(8, true) };
  if (n >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d)
    return { width: Math.abs(v.getInt32(18, true)), height: Math.abs(v.getInt32(22, true)) };
  if (n >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < n) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1]!;
      const length = v.getUint16(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { width: v.getUint16(i + 7), height: v.getUint16(i + 5) };
      i += 2 + length;
    }
  }
  return null;
}

/** Maior lado depois da redução: QR de e-mail cabe com folga e o jsQR fica rápido. */
const MAX_SIDE = 1400;
const MIN_SIDE = 40;

type JsQr = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { inversionAttempts?: 'dontInvert' | 'onlyInvert' | 'attemptBoth' | 'invertFirst' },
) => { data: string } | null;

let jsQrPromise: Promise<JsQr> | null = null;
const loadJsQr = () => (jsQrPromise ??= import('jsqr').then((m) => m.default as unknown as JsQr));

/** Procura um QR em pixels RGBA (também usado nos testes, sem canvas). */
export async function decodeRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<string | null> {
  const jsQR = await loadJsQr();
  return jsQR(data, width, height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
}

function canvasFor(width: number, height: number) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

async function pixelsOf(image: ExtractedImage) {
  const dims = imageDimensions(image.bytes);
  if (!dims || dims.width * dims.height > MAX_PIXELS) return null;
  const bitmap = await createImageBitmap(new Blob([image.bytes as BlobPart], { type: image.mimeType }));
  try {
    if (bitmap.width < MIN_SIDE || bitmap.height < MIN_SIDE) return null;
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvasFor(width, height).getContext('2d') as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    return { data: ctx.getImageData(0, 0, width, height).data, width, height };
  } finally {
    bitmap.close();
  }
}

/** Decodificador do navegador; null onde não há como desenhar imagens (testes, servidor). */
export function createBrowserQrDecoder(): QrDecoder | null {
  if (typeof createImageBitmap !== 'function') return null;
  if (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined') return null;
  return async (images) => {
    const found: DecodedQr[] = [];
    const seen = new Set<string>();
    for (const image of images) {
      try {
        const px = await pixelsOf(image);
        if (!px) continue;
        const text = await decodeRgba(px.data, px.width, px.height);
        if (text && !seen.has(text)) {
          seen.add(text);
          found.push({ text, source: image.name });
        }
      } catch {
        /* imagem corrompida ou formato não suportado: segue para a próxima */
      }
    }
    return found;
  };
}
