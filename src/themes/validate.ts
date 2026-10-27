import { contrastRatio, isHexColor, normalizeHex, readableOn } from './colors.js';
import {
  COLOR_TOKENS,
  LOGO_TYPES,
  MAX_LOGO_BYTES,
  MIN_CONTRAST,
  THEME_FONTS,
  THEME_FORMAT,
  TOKEN_LABELS,
  type ColorToken,
  type ThemeBrand,
  type ThemeManifest,
  type ThemeMode,
  type ThemePalette,
} from './format.js';

export type ThemeParseResult =
  | { readonly ok: true; readonly theme: ThemeManifest; readonly warnings: string[] }
  | { readonly ok: false; readonly errors: string[] };

const ID = /^[a-z0-9][a-z0-9-]{1,63}$/;
const DATA_URL = /^data:([a-z+/.-]+);base64,([A-Za-z0-9+/]+={0,2})$/;
const TOP_KEYS = new Set([
  '$schema',
  'format',
  'id',
  'name',
  'author',
  'version',
  'description',
  'license',
  'homepage',
  'colors',
  'radius',
  'font',
  'brand',
]);
const MODE_LABEL: Record<ThemeMode, string> = { light: 'claro', dark: 'escuro' };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Tamanho real (em bytes) de um conteúdo base64. */
const base64Bytes = (b64: string) =>
  Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);

/** Confere uma logo em data URL: só imagens permitidas e no máximo `MAX_LOGO_BYTES`. */
export function checkLogo(value: unknown): string | null {
  if (typeof value !== 'string') return 'a logo precisa ser uma imagem em data URL';
  const m = DATA_URL.exec(value);
  if (!m || !(LOGO_TYPES as readonly string[]).includes(m[1]!))
    return 'a logo precisa ser PNG, JPEG, WebP ou SVG';
  if (base64Bytes(m[2]!) > MAX_LOGO_BYTES) return `a logo passa de ${MAX_LOGO_BYTES / 1024} KB`;
  return null;
}

function text(
  obj: Record<string, unknown>,
  key: string,
  max: number,
  errors: string[],
  required = false,
): string | undefined {
  const v = obj[key];
  if (v === undefined || v === null || v === '') {
    if (required) errors.push(`O campo “${key}” é obrigatório.`);
    return undefined;
  }
  if (typeof v !== 'string') {
    errors.push(`O campo “${key}” precisa ser texto.`);
    return undefined;
  }
  const t = v.trim();
  if (t.length > max) {
    errors.push(`O campo “${key}” passa de ${max} caracteres.`);
    return undefined;
  }
  return t || undefined;
}

function palette(raw: unknown, mode: ThemeMode, errors: string[], warnings: string[]): ThemePalette {
  if (raw === undefined) return {};
  if (!isObject(raw)) {
    errors.push(`As cores do modo ${MODE_LABEL[mode]} precisam ser um objeto.`);
    return {};
  }
  const out: Partial<Record<ColorToken, string>> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!(COLOR_TOKENS as readonly string[]).includes(key)) {
      warnings.push(`A cor “${key}” (modo ${MODE_LABEL[mode]}) não existe e foi ignorada.`);
      continue;
    }
    if (!isHexColor(value)) {
      errors.push(`A cor “${key}” (modo ${MODE_LABEL[mode]}) precisa estar em hexadecimal, como #1a73e8.`);
      continue;
    }
    out[key as ColorToken] = normalizeHex(value);
  }
  return out;
}

/** Avisos de contraste (WCAG AA, 4,5:1) para os pares de cor que o tema define. */
export function contrastWarnings(p: ThemePalette, mode: ThemeMode): string[] {
  const warnings: string[] = [];
  const pairs: [ColorToken, ColorToken][] = [
    ['foreground', 'background'],
    ['mutedForeground', 'background'],
    ['sidebarForeground', 'sidebar'],
    ['foreground', 'card'],
  ];
  for (const [fg, bg] of pairs) {
    const a = p[fg];
    const b = p[bg];
    if (a && b && contrastRatio(a, b) < MIN_CONTRAST)
      warnings.push(
        `Modo ${MODE_LABEL[mode]}: “${TOKEN_LABELS[fg]}” sobre “${TOKEN_LABELS[bg]}” tem contraste ${contrastRatio(a, b).toFixed(1)}:1 (mínimo 4,5:1).`,
      );
  }
  if (p.primary) {
    const fg = p.primaryForeground ?? readableOn(p.primary);
    const ratio = contrastRatio(fg, p.primary);
    if (ratio < MIN_CONTRAST)
      warnings.push(
        `Modo ${MODE_LABEL[mode]}: o texto dos botões tem contraste ${ratio.toFixed(1)}:1 com a cor principal (mínimo 4,5:1).`,
      );
  }
  return warnings;
}

/**
 * Lê e valida um tema vindo de qualquer lugar (arquivo da comunidade, editor, armazenamento).
 * Nunca lança: devolve os erros em português para mostrar a quem importou.
 */
export function parseTheme(input: unknown): ThemeParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObject(input))
    return { ok: false, errors: ['O arquivo não é um tema do Inspetor (esperado um objeto JSON).'] };

  if (input.format !== THEME_FORMAT) {
    const newer = typeof input.format === 'number' && input.format > THEME_FORMAT;
    return {
      ok: false,
      errors: [
        newer
          ? `Este tema usa o formato ${String(input.format)}, de uma versão mais nova do app. Atualize o Inspetor.`
          : 'O arquivo não é um tema do Inspetor (campo “format” ausente ou inválido).',
      ],
    };
  }
  for (const key of Object.keys(input))
    if (!TOP_KEYS.has(key)) warnings.push(`O campo “${key}” não existe e foi ignorado.`);

  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (!ID.test(id)) errors.push('O “id” precisa ter de 2 a 64 letras minúsculas, números ou hífens.');
  const name = text(input, 'name', 60, errors, true);
  const author = text(input, 'author', 80, errors);
  const version = text(input, 'version', 20, errors);
  const description = text(input, 'description', 280, errors);
  const license = text(input, 'license', 40, errors);
  const homepage = text(input, 'homepage', 300, errors);
  if (homepage && !/^https:\/\/[^\s]+$/.test(homepage))
    errors.push('A “homepage” precisa começar com https://.');

  const colorsRaw = input.colors ?? {};
  if (!isObject(colorsRaw)) errors.push('O campo “colors” precisa ter “light” e/ou “dark”.');
  const colors = isObject(colorsRaw)
    ? {
        light: palette(colorsRaw.light, 'light', errors, warnings),
        dark: palette(colorsRaw.dark, 'dark', errors, warnings),
      }
    : { light: {}, dark: {} };

  let radius: number | undefined;
  if (input.radius !== undefined) {
    if (
      typeof input.radius !== 'number' ||
      !Number.isFinite(input.radius) ||
      input.radius < 0 ||
      input.radius > 1.5
    )
      errors.push('O “radius” precisa ser um número entre 0 e 1,5.');
    else radius = Math.round(input.radius * 1000) / 1000;
  }

  let font: ThemeManifest['font'];
  if (input.font !== undefined) {
    if ((THEME_FONTS as readonly unknown[]).includes(input.font)) font = input.font as ThemeManifest['font'];
    else errors.push(`A fonte precisa ser uma destas: ${THEME_FONTS.join(', ')}.`);
  }

  let brand: ThemeBrand | undefined;
  if (input.brand !== undefined) {
    if (!isObject(input.brand)) errors.push('O campo “brand” precisa ser um objeto.');
    else {
      const b = input.brand;
      const brandName = text(b, 'name', 60, errors);
      const out: { name?: string; logo?: string; logoDark?: string } = {};
      if (brandName) out.name = brandName;
      for (const key of ['logo', 'logoDark'] as const) {
        if (b[key] === undefined || b[key] === null || b[key] === '') continue;
        const problem = checkLogo(b[key]);
        if (problem) errors.push(`Marca: ${problem}.`);
        else out[key] = b[key] as string;
      }
      if (Object.keys(out).length) brand = out;
    }
  }

  if (errors.length) return { ok: false, errors };
  warnings.push(...contrastWarnings(colors.light, 'light'), ...contrastWarnings(colors.dark, 'dark'));
  const theme: ThemeManifest = {
    format: THEME_FORMAT,
    id,
    name: name!,
    ...(author && { author }),
    ...(version && { version }),
    ...(description && { description }),
    ...(license && { license }),
    ...(homepage && { homepage }),
    colors,
    ...(radius !== undefined && { radius }),
    ...(font && { font }),
    ...(brand && { brand }),
  };
  return { ok: true, theme, warnings };
}
