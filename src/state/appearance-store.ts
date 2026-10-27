import { create } from 'zustand';
import { useSettingsStore } from './settings-store';
import {
  BUNDLED_THEMES,
  DEFAULT_THEME,
  DEFAULT_THEME_ID,
  THEME_FORMAT,
  isBundledId,
  parseTheme,
  themeCssVars,
  type CatalogTheme,
  type ThemeManifest,
  type ThemeParseResult,
} from '@/themes';

export const APPEARANCE_KEY = 'inspetor:aparencia';
/** Cópia das variáveis do tema ativo, lida pelo public/theme-init.js antes de o app carregar. */
export const APPEARANCE_CSS_KEY = 'inspetor:aparencia:css';
export const MAX_CUSTOM_THEMES = 30;
/** PLT-16: cópia do tema da empresa (vem do servidor), para a primeira pintura já sair com ele. */
export const COMPANY_THEME_KEY = 'inspetor:aparencia:empresa';

interface Persisted {
  readonly activeId: string;
  readonly custom: ThemeManifest[];
}

export type EditorTab = 'temas' | 'editor';

interface AppearanceState {
  activeId: string;
  /** Temas criados ou importados por esta pessoa (ficam neste navegador). */
  custom: ThemeManifest[];
  tab: EditorTab;
  /** Tema aberto no editor (cópia; só vale depois de salvar). */
  editing: ThemeManifest | null;
  /**
   * PLT-16: tema definido pelo administrador para toda a equipe. Quando existe, vale no lugar do
   * tema escolhido aqui (cada pessoa ainda escolhe claro ou escuro).
   */
  company: ThemeManifest | null;

  setActive(id: string): void;
  /** Tema da empresa vindo do servidor (null = a empresa não definiu). */
  setCompanyTheme(theme: ThemeManifest | null): void;
  saveTheme(theme: ThemeManifest): ThemeParseResult;
  removeTheme(id: string): void;
  importTheme(json: string): ThemeParseResult;
  exportTheme(id: string): string | null;
  openDialog(tab?: EditorTab): void;
  closeDialog(): void;
  /** Abre o editor: com um tema da pessoa edita ele; com um do app, cria uma cópia. */
  edit(id?: string): void;
}

function read(): Persisted {
  try {
    const raw = JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? 'null') as Partial<Persisted> | null;
    const custom = Array.isArray(raw?.custom)
      ? raw.custom.flatMap((t) => {
          const r = parseTheme(t);
          return r.ok && !isBundledId(r.theme.id) ? [r.theme] : [];
        })
      : [];
    return { activeId: typeof raw?.activeId === 'string' ? raw.activeId : DEFAULT_THEME_ID, custom };
  } catch {
    return { activeId: DEFAULT_THEME_ID, custom: [] };
  }
}

export function allThemes(custom: readonly ThemeManifest[]): CatalogTheme[] {
  return [...BUNDLED_THEMES, ...custom.map((theme) => ({ theme, origin: 'meu' as const }))];
}

export function findTheme(id: string, custom: readonly ThemeManifest[]): ThemeManifest | undefined {
  return allThemes(custom).find((t) => t.theme.id === id)?.theme;
}

export const selectActiveTheme = (
  s: Pick<AppearanceState, 'activeId' | 'custom'> & { company?: ThemeManifest | null },
): ThemeManifest => s.company ?? findTheme(s.activeId, s.custom) ?? DEFAULT_THEME;

/** O tema escolhido nesta conta (sem o da empresa). */
export const selectOwnTheme = (s: Pick<AppearanceState, 'activeId' | 'custom'>): ThemeManifest =>
  findTheme(s.activeId, s.custom) ?? DEFAULT_THEME;

function readCompany(): ThemeManifest | null {
  try {
    const r = parseTheme(JSON.parse(localStorage.getItem(COMPANY_THEME_KEY) ?? 'null'));
    return r.ok ? r.theme : null;
  } catch {
    return null;
  }
}

const slug = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'tema';

/** Um id que ainda não existe (nem nos temas do app, nem nos da pessoa). */
export function uniqueThemeId(base: string, custom: readonly ThemeManifest[], ignoreId?: string): string {
  const taken = new Set(allThemes(custom).map((t) => t.theme.id));
  if (ignoreId) taken.delete(ignoreId);
  let id = slug(base);
  if (id.length < 2) id = `${id}-tema`;
  if (!taken.has(id)) return id;
  for (let n = 2; ; n++) if (!taken.has(`${id}-${n}`)) return `${id}-${n}`;
}

export function newThemeFrom(base: ThemeManifest, custom: readonly ThemeManifest[]): ThemeManifest {
  const name = base.id === DEFAULT_THEME_ID ? 'Meu tema' : `${base.name} (personalizado)`.slice(0, 60);
  return {
    ...base,
    format: THEME_FORMAT,
    id: uniqueThemeId(name, custom),
    name,
    author: undefined,
    version: '1.0.0',
    colors: { light: { ...base.colors.light }, dark: { ...base.colors.dark } },
  };
}

export function createAppearanceStore() {
  const initial = read();
  let company = readCompany();

  const writeCss = (theme: ThemeManifest) =>
    localStorage.setItem(
      APPEARANCE_CSS_KEY,
      JSON.stringify({ light: themeCssVars(theme, 'light'), dark: themeCssVars(theme, 'dark') }),
    );

  const persist = (activeId: string, custom: ThemeManifest[]) => {
    const theme = company ?? findTheme(activeId, custom) ?? DEFAULT_THEME;
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ activeId, custom } satisfies Persisted));
      localStorage.setItem(
        APPEARANCE_CSS_KEY,
        JSON.stringify({ light: themeCssVars(theme, 'light'), dark: themeCssVars(theme, 'dark') }),
      );
    } catch {
      throw new Error(
        'Não há espaço neste navegador para guardar o tema. Use uma logo menor ou exclua temas.',
      );
    }
  };

  return create<AppearanceState>()((set, get) => ({
    activeId: findTheme(initial.activeId, initial.custom) ? initial.activeId : DEFAULT_THEME_ID,
    custom: initial.custom,
    tab: 'temas',
    editing: null,
    company,

    setCompanyTheme(theme) {
      company = theme;
      try {
        if (theme) localStorage.setItem(COMPANY_THEME_KEY, JSON.stringify(theme));
        else localStorage.removeItem(COMPANY_THEME_KEY);
        writeCss(theme ?? findTheme(get().activeId, get().custom) ?? DEFAULT_THEME);
      } catch {
        /* sem espaço: vale nesta aba mesmo assim */
      }
      set({ company: theme });
    },

    setActive(id) {
      if (!findTheme(id, get().custom)) return;
      persist(id, get().custom);
      set({ activeId: id });
    },

    saveTheme(theme) {
      const result = parseTheme(theme);
      if (!result.ok) return result;
      const { custom } = get();
      const saved = isBundledId(result.theme.id)
        ? { ...result.theme, id: uniqueThemeId(result.theme.name, custom) }
        : result.theme;
      const exists = custom.some((t) => t.id === saved.id);
      if (!exists && custom.length >= MAX_CUSTOM_THEMES)
        return {
          ok: false,
          errors: [`Limite de ${MAX_CUSTOM_THEMES} temas atingido. Exclua algum para salvar.`],
        };
      const next = exists ? custom.map((t) => (t.id === saved.id ? saved : t)) : [...custom, saved];
      try {
        persist(saved.id, next);
      } catch (e) {
        return { ok: false, errors: [(e as Error).message] };
      }
      set({ custom: next, activeId: saved.id, editing: saved });
      return { ok: true, theme: saved, warnings: result.warnings };
    },

    removeTheme(id) {
      const next = get().custom.filter((t) => t.id !== id);
      const activeId = get().activeId === id ? DEFAULT_THEME_ID : get().activeId;
      try {
        persist(activeId, next);
      } catch {
        /* remover só libera espaço */
      }
      set({ custom: next, activeId });
    },

    importTheme(json) {
      let data: unknown;
      try {
        data = JSON.parse(json);
      } catch {
        return { ok: false, errors: ['O arquivo não é um JSON válido.'] };
      }
      const parsed = parseTheme(data);
      if (!parsed.ok) return parsed;
      // Um tema importado nunca substitui um tema do app.
      const theme = isBundledId(parsed.theme.id)
        ? { ...parsed.theme, id: uniqueThemeId(`${parsed.theme.id}-importado`, get().custom) }
        : parsed.theme;
      const saved = get().saveTheme(theme);
      return saved.ok ? { ...saved, warnings: [...parsed.warnings] } : saved;
    },

    exportTheme(id) {
      const theme = findTheme(id, get().custom);
      return theme ? `${JSON.stringify(theme, null, 2)}\n` : null;
    },

    /** Abre "Aparência" nas configurações. */
    openDialog(tab = 'temas') {
      set({ tab });
      useSettingsStore.getState().openSettings('aparencia');
    },

    /** Sai do editor (ao fechar as configurações). */
    closeDialog() {
      set({ editing: null, tab: 'temas' });
    },

    edit(id) {
      const { custom } = get();
      const base = findTheme(id ?? get().activeId, custom) ?? DEFAULT_THEME;
      const mine = custom.some((t) => t.id === base.id);
      set({ editing: mine ? base : newThemeFrom(base, custom), tab: 'editor' });
      useSettingsStore.getState().openSettings('aparencia');
    },
  }));
}

export const useAppearanceStore = createAppearanceStore();
