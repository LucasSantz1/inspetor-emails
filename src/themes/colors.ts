/** Utilitários de cor em hexadecimal: contraste (WCAG 2.1) e texto legível sobre um fundo. */

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export const isHexColor = (value: unknown): value is string => typeof value === 'string' && HEX.test(value);

export function hexToRgb(hex: string): [number, number, number] {
  if (!isHexColor(hex)) throw new Error(`Cor inválida: ${hex}`);
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** Normaliza para #rrggbb minúsculo (o formato do seletor de cor do navegador). */
export function normalizeHex(hex: string): string {
  return `#${hexToRgb(hex)
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste entre duas cores (1 a 21). O mínimo para texto normal é 4,5. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Branco ou quase preto, o que tiver mais contraste com o fundo. */
export function readableOn(background: string): string {
  return contrastRatio('#ffffff', background) >= contrastRatio('#0a0a0a', background) ? '#ffffff' : '#0a0a0a';
}
