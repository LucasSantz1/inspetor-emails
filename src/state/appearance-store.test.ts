import {
  APPEARANCE_CSS_KEY,
  APPEARANCE_KEY,
  MAX_CUSTOM_THEMES,
  createAppearanceStore,
  selectActiveTheme,
} from './appearance-store';
import type { ThemeManifest } from '@/themes';

const logo = 'data:image/svg+xml;base64,PHN2Zy8+';
const theme = (over: Partial<ThemeManifest> = {}): ThemeManifest => ({
  format: 1,
  id: 'gm-imobiliaria',
  name: 'GM Imobiliária',
  colors: { light: { primary: '#0b5cad' }, dark: {} },
  brand: { name: 'GM Imobiliária', logo },
  ...over,
});

beforeEach(() => localStorage.clear());

describe('aparência (temas)', () => {
  it('começa no tema Padrão', () => {
    const store = createAppearanceStore();
    expect(selectActiveTheme(store.getState()).id).toBe('padrao');
  });

  it('salva o tema da empresa, passa a usá-lo e guarda as cores para a próxima abertura', () => {
    const store = createAppearanceStore();
    const r = store.getState().saveTheme(theme());
    expect(r.ok).toBe(true);
    expect(store.getState().activeId).toBe('gm-imobiliaria');
    const css = JSON.parse(localStorage.getItem(APPEARANCE_CSS_KEY)!) as Record<
      string,
      Record<string, string>
    >;
    expect(css.light!['--primary']).toBe('#0b5cad');

    const reopened = createAppearanceStore();
    expect(selectActiveTheme(reopened.getState()).brand?.name).toBe('GM Imobiliária');
  });

  it('não deixa um tema salvo ou importado tomar o lugar de um tema do app', () => {
    const store = createAppearanceStore();
    const saved = store.getState().saveTheme(theme({ id: 'oceano', name: 'Oceano azul' }));
    expect(saved.ok && saved.theme.id).not.toBe('oceano');
    const imported = store.getState().importTheme(JSON.stringify(theme({ id: 'floresta' })));
    expect(imported.ok && imported.theme.id).toBe('floresta-importado');
  });

  it('exporta e importa o mesmo tema, com logo', () => {
    const a = createAppearanceStore();
    a.getState().saveTheme(theme());
    const json = a.getState().exportTheme('gm-imobiliaria')!;
    localStorage.clear();
    const b = createAppearanceStore();
    const r = b.getState().importTheme(json);
    expect(r.ok).toBe(true);
    expect(selectActiveTheme(b.getState())).toEqual(selectActiveTheme(a.getState()));
  });

  it('explica por que um arquivo não foi importado', () => {
    const store = createAppearanceStore();
    const notJson = store.getState().importTheme('{oops');
    expect(!notJson.ok && notJson.errors[0]).toMatch(/JSON/);
    const bad = store
      .getState()
      .importTheme(JSON.stringify(theme({ brand: { logo: 'data:text/html;base64,AAAA' } })));
    expect(!bad.ok && bad.errors.join(' ')).toMatch(/PNG, JPEG/);
    expect(store.getState().custom).toHaveLength(0);
  });

  it('ignora dados corrompidos no armazenamento', () => {
    localStorage.setItem(
      APPEARANCE_KEY,
      JSON.stringify({ activeId: 'x', custom: [{ format: 1, id: '!!' }, theme()] }),
    );
    const store = createAppearanceStore();
    expect(store.getState().custom.map((t) => t.id)).toEqual(['gm-imobiliaria']);
    expect(store.getState().activeId).toBe('padrao');
  });

  it('editar um tema do app cria uma cópia; editar o seu edita o próprio', () => {
    const store = createAppearanceStore();
    store.getState().edit('oceano');
    const copy = store.getState().editing!;
    expect(copy.id).not.toBe('oceano');
    expect(copy.colors.light.primary).toBe('#0b5cad');
    store.getState().saveTheme(theme());
    store.getState().edit('gm-imobiliaria');
    expect(store.getState().editing!.id).toBe('gm-imobiliaria');
    expect(store.getState().tab).toBe('editor');
  });

  it('volta ao Padrão ao excluir o tema em uso e respeita o limite de temas', () => {
    const store = createAppearanceStore();
    store.getState().saveTheme(theme());
    store.getState().removeTheme('gm-imobiliaria');
    expect(store.getState().activeId).toBe('padrao');
    for (let i = 0; i < MAX_CUSTOM_THEMES; i++)
      expect(store.getState().saveTheme(theme({ id: `t-${i}`, name: `T ${i}`, brand: undefined })).ok).toBe(
        true,
      );
    const over = store.getState().saveTheme(theme({ id: 'mais-um', brand: undefined }));
    expect(!over.ok && over.errors[0]).toMatch(/Limite/);
  });
});
