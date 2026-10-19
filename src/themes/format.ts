/**
 * Formato aberto de tema do Inspetor de E-mails (versão 1).
 *
 * Um tema é só DADOS (JSON): cores em hexadecimal, cantos, fonte e marca da empresa.
 * Não aceita CSS nem código, para que um tema baixado da comunidade nunca execute nada nem
 * esconda um alerta de golpe. As cores de risco (golpe, suspeito…) não podem ser trocadas.
 *
 * Referência para quem cria temas: docs/temas.md · esquema: src/themes/schema-v1.json
 */

export const THEME_FORMAT = 1;

/** Cores que um tema pode definir. Todas opcionais: o que faltar usa a cor padrão do app. */
export const COLOR_TOKENS = [
  'primary',
  'primaryForeground',
  'background',
  'foreground',
  'card',
  'sidebar',
  'sidebarForeground',
  'accent',
  'muted',
  'mutedForeground',
  'border',
] as const;

export type ColorToken = (typeof COLOR_TOKENS)[number];
export type ThemePalette = Partial<Record<ColorToken, string>>;
export type ThemeMode = 'light' | 'dark';

/** Fontes disponíveis: só as que já vêm com o app (nada é baixado de fora). */
export const THEME_FONTS = ['geist', 'sistema', 'serifada'] as const;
export type ThemeFont = (typeof THEME_FONTS)[number];

export interface ThemeBrand {
  /** Nome da empresa, mostrado na barra lateral e na aba do navegador. */
  readonly name?: string;
  /** Logo em data URL (PNG, JPEG, WebP ou SVG), até `MAX_LOGO_BYTES`. */
  readonly logo?: string;
  /** Logo alternativa para o modo escuro. */
  readonly logoDark?: string;
}

export interface ThemeManifest {
  readonly format: typeof THEME_FORMAT;
  /** Identificador único: letras minúsculas, números e hífen. */
  readonly id: string;
  readonly name: string;
  readonly author?: string;
  readonly version?: string;
  readonly description?: string;
  /** Licença do tema (ex.: CC0-1.0, CC-BY-4.0). */
  readonly license?: string;
  /** Página do tema ou do autor (https). */
  readonly homepage?: string;
  readonly colors: { readonly light: ThemePalette; readonly dark: ThemePalette };
  /** Arredondamento dos cantos, em rem (0 a 1.5). */
  readonly radius?: number;
  readonly font?: ThemeFont;
  readonly brand?: ThemeBrand;
}

export const MAX_LOGO_BYTES = 256 * 1024;
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'] as const;
export const MIN_CONTRAST = 4.5;

/** Nomes das cores no editor (para pessoas, não para o código). */
export const TOKEN_LABELS: Record<ColorToken, string> = {
  primary: 'Cor principal (botões)',
  primaryForeground: 'Texto sobre a cor principal',
  background: 'Fundo',
  foreground: 'Texto',
  card: 'Cartões e janelas',
  sidebar: 'Barra lateral',
  sidebarForeground: 'Texto da barra lateral',
  accent: 'Destaque (seleção e hover)',
  muted: 'Fundo suave',
  mutedForeground: 'Texto secundário',
  border: 'Bordas',
};

export const FONT_LABELS: Record<ThemeFont, string> = {
  geist: 'Geist (padrão)',
  sistema: 'Fonte do sistema',
  serifada: 'Serifada',
};

export const RADIUS_PRESETS = [
  { value: 0, label: 'Retos' },
  { value: 0.375, label: 'Suaves' },
  { value: 0.625, label: 'Padrão' },
  { value: 1, label: 'Arredondados' },
] as const;
