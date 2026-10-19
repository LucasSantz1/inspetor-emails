/**
 * Logo da assinatura (PRD-10): a logo do tema da empresa, pronta para ir embutida no e-mail.
 * SVG vira PNG (muitos programas de e-mail não mostram SVG). Sem logo, ou se algo falhar, a
 * mensagem segue só com a assinatura em texto.
 */
import { selectActiveTheme, useAppearanceStore } from '@/state/appearance-store';
import { logoFor } from '@/themes';

export interface SignatureLogo {
  readonly contentType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  readonly contentBase64: string;
}

const MAX_BYTES = 200 * 1024;
const RASTER_HEIGHT = 128;

async function svgToPng(dataUrl: string): Promise<string | null> {
  const img = new Image();
  img.decoding = 'async';
  img.src = dataUrl;
  await img.decode();
  const ratio = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 3;
  const height = RASTER_HEIGHT;
  const width = Math.min(1024, Math.round(height * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/png').split(',')[1] ?? null;
}

export async function signatureLogo(): Promise<SignatureLogo | null> {
  const logo = logoFor(selectActiveTheme(useAppearanceStore.getState()), 'light');
  const m = logo ? /^data:(image\/(?:png|jpeg|gif|webp|svg\+xml));base64,(.+)$/.exec(logo) : null;
  if (!m) return null;
  try {
    const type = m[1]!;
    const base64 = type === 'image/svg+xml' ? await svgToPng(logo!) : m[2]!;
    if (!base64 || (base64.length * 3) / 4 > MAX_BYTES) return null;
    return {
      contentType: (type === 'image/svg+xml' ? 'image/png' : type) as SignatureLogo['contentType'],
      contentBase64: base64,
    };
  } catch {
    return null;
  }
}

/** Há logo no tema? (para a tela da conta mostrar a opção) */
export function themeHasLogo(): boolean {
  return !!logoFor(selectActiveTheme(useAppearanceStore.getState()), 'light');
}
