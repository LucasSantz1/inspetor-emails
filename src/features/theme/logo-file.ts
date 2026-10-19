import { LOGO_TYPES, MAX_LOGO_BYTES, checkLogo } from '@/themes';

const MAX_SIDE = 480;

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Não foi possível ler a imagem.'));
    reader.readAsDataURL(blob);
  });
}

/** Reduz uma imagem grande (PNG, JPEG, WebP) para caber no limite, mantendo a proporção. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const [type, quality] of [
    ['image/png', undefined],
    ['image/webp', 0.9],
    ['image/webp', 0.75],
  ] as const) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
    if (blob && blob.size <= MAX_LOGO_BYTES) return blob;
  }
  throw new Error('A imagem continua grande demais mesmo reduzida.');
}

/**
 * Prepara a logo enviada para guardar no tema: confere o tipo, reduz imagens grandes e devolve
 * uma data URL já validada.
 */
export async function logoFromFile(file: File): Promise<string> {
  if (!(LOGO_TYPES as readonly string[]).includes(file.type))
    throw new Error('Use uma imagem PNG, JPEG, WebP ou SVG.');
  let blob: Blob = file;
  if (file.size > MAX_LOGO_BYTES) {
    if (file.type === 'image/svg+xml') throw new Error(`O SVG passa de ${MAX_LOGO_BYTES / 1024} KB.`);
    blob = await shrink(file);
  }
  const url = await readAsDataUrl(blob);
  const problem = checkLogo(url);
  if (problem) throw new Error(`Não foi possível usar a imagem: ${problem}.`);
  return url;
}
