import type { ThemeManifest } from './format';
import { parseTheme } from './validate';

export type ThemeOrigin = 'app' | 'comunidade' | 'meu';

export interface CatalogTheme {
  readonly theme: ThemeManifest;
  readonly origin: ThemeOrigin;
}

/**
 * Temas que vêm com o app: `builtin/` (mantidos pelo projeto) e `community/` (enviados por pull
 * request). Para publicar um tema, basta adicionar um arquivo .json numa dessas pastas.
 */
const builtinFiles = import.meta.glob<{ default: unknown }>('./builtin/*.json', { eager: true });
const communityFiles = import.meta.glob<{ default: unknown }>('./community/*.json', { eager: true });

function load(files: Record<string, { default: unknown }>, origin: ThemeOrigin): CatalogTheme[] {
  const out: CatalogTheme[] = [];
  for (const [path, mod] of Object.entries(files)) {
    const result = parseTheme(mod.default);
    if (result.ok) out.push({ theme: result.theme, origin });
    else console.error(`Tema inválido em ${path}: ${result.errors.join(' ')}`);
  }
  return out;
}

const ORDER = ['padrao', 'oceano', 'floresta', 'terracota', 'grafite', 'alto-contraste'];

export const BUNDLED_THEMES: readonly CatalogTheme[] = [
  ...load(builtinFiles, 'app').sort((a, b) => ORDER.indexOf(a.theme.id) - ORDER.indexOf(b.theme.id)),
  ...load(communityFiles, 'comunidade').sort((a, b) => a.theme.name.localeCompare(b.theme.name, 'pt-BR')),
];

export const DEFAULT_THEME_ID = 'padrao';

export const DEFAULT_THEME: ThemeManifest = BUNDLED_THEMES.find(
  (t) => t.theme.id === DEFAULT_THEME_ID,
)!.theme;

export const isBundledId = (id: string) => BUNDLED_THEMES.some((t) => t.theme.id === id);
