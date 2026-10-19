import { readableOn } from './colors';
import type { ThemeFont, ThemeManifest, ThemeMode, ThemePalette } from './format';

/** Todas as variáveis CSS que um tema pode alterar (para limpar ao trocar de tema). */
export const THEME_CSS_VARS = [
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--popover',
  '--popover-foreground',
  '--primary',
  '--primary-foreground',
  '--ring',
  '--secondary',
  '--secondary-foreground',
  '--accent',
  '--accent-foreground',
  '--muted',
  '--muted-foreground',
  '--border',
  '--input',
  '--sidebar',
  '--sidebar-foreground',
  '--sidebar-accent',
  '--sidebar-accent-foreground',
  '--sidebar-border',
  '--radius',
  '--app-font',
] as const;

/**
 * Cores padrão do app em hexadecimal (aproximação do tema "zinc" do index.css). Usadas só nas
 * prévias, que precisam de uma paleta completa independente do modo atual da tela.
 */
export const DEFAULT_PALETTES: Record<ThemeMode, Required<ThemePalette>> = {
  light: {
    primary: '#18181b',
    primaryForeground: '#fafafa',
    background: '#ffffff',
    foreground: '#09090b',
    card: '#ffffff',
    sidebar: '#fafafa',
    sidebarForeground: '#09090b',
    accent: '#f4f4f5',
    muted: '#f4f4f5',
    mutedForeground: '#71717a',
    border: '#e4e4e7',
  },
  dark: {
    primary: '#e4e4e7',
    primaryForeground: '#18181b',
    background: '#09090b',
    foreground: '#fafafa',
    card: '#121214',
    sidebar: '#121214',
    sidebarForeground: '#fafafa',
    accent: '#27272a',
    muted: '#27272a',
    mutedForeground: '#a1a1aa',
    border: '#2a2a2e',
  },
};

export const FONT_STACKS: Record<ThemeFont, string> = {
  geist: "'Geist Variable', ui-sans-serif, system-ui, sans-serif",
  sistema: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  serifada: "ui-serif, Georgia, Cambria, 'Times New Roman', serif",
};

/**
 * Converte um tema em variáveis CSS para um modo.
 * `complete: false` (tela do app): só o que o tema define, o resto fica com o CSS padrão.
 * `complete: true` (prévias): paleta inteira, preenchendo com as cores padrão.
 */
export function themeCssVars(
  theme: ThemeManifest,
  mode: ThemeMode,
  { complete = false }: { complete?: boolean } = {},
): Record<string, string> {
  const p: ThemePalette = complete
    ? { ...DEFAULT_PALETTES[mode], ...theme.colors[mode] }
    : theme.colors[mode];
  const vars: Record<string, string> = {};
  const set = (name: string, value: string | undefined) => {
    if (value) vars[name] = value;
  };

  set('--background', p.background);
  set('--foreground', p.foreground);
  set('--card', p.card ?? p.background);
  set('--popover', p.card ?? p.background);
  set('--card-foreground', p.foreground);
  set('--popover-foreground', p.foreground);
  if (p.primary) {
    set('--primary', p.primary);
    set('--ring', p.primary);
    set('--primary-foreground', p.primaryForeground ?? readableOn(p.primary));
  }
  set('--accent', p.accent);
  set('--secondary', p.accent);
  set('--accent-foreground', p.accent ? (p.foreground ?? readableOn(p.accent)) : undefined);
  set('--secondary-foreground', p.accent ? (p.foreground ?? readableOn(p.accent)) : undefined);
  set('--muted', p.muted);
  set('--muted-foreground', p.mutedForeground);
  set('--border', p.border);
  set('--input', p.border);
  if (p.sidebar) {
    const fg = p.sidebarForeground ?? readableOn(p.sidebar);
    set('--sidebar', p.sidebar);
    set('--sidebar-foreground', fg);
    set('--sidebar-accent', `color-mix(in oklab, ${p.sidebar} 88%, ${fg})`);
    set('--sidebar-accent-foreground', fg);
    set('--sidebar-border', p.border ?? `color-mix(in oklab, ${p.sidebar} 85%, ${fg})`);
  } else {
    set('--sidebar-foreground', p.sidebarForeground);
    set('--sidebar-border', p.border);
  }
  if (theme.radius !== undefined) vars['--radius'] = `${theme.radius}rem`;
  if (theme.font && (complete || theme.font !== 'geist')) vars['--app-font'] = FONT_STACKS[theme.font];
  return vars;
}

/** Logo certa para o modo (a escura, se houver, no modo escuro). */
export function logoFor(theme: ThemeManifest, mode: ThemeMode): string | undefined {
  return (mode === 'dark' ? theme.brand?.logoDark : undefined) ?? theme.brand?.logo;
}
