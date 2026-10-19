import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  BUNDLED_THEMES,
  DEFAULT_PALETTES,
  MAX_LOGO_BYTES,
  checkLogo,
  contrastRatio,
  contrastWarnings,
  normalizeHex,
  parseTheme,
  readableOn,
  themeCssVars,
  logoFor,
  type ThemeManifest,
} from '@/themes';

const minimal = { format: 1, id: 'meu-tema', name: 'Meu tema', colors: { light: { primary: '#1A73E8' } } };
const png = (bytes: number) => `data:image/png;base64,${'A'.repeat(Math.ceil((bytes * 4) / 3 / 4) * 4)}`;

describe('cores', () => {
  it('calcula contraste e escolhe texto legível', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
    expect(readableOn('#0b5cad')).toBe('#ffffff');
    expect(readableOn('#ffd400')).toBe('#0a0a0a');
    expect(normalizeHex('#ABC')).toBe('#aabbcc');
  });
});

describe('validação do formato de tema', () => {
  it('aceita um tema mínimo e normaliza as cores', () => {
    const r = parseTheme(minimal);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.theme.colors).toEqual({ light: { primary: '#1a73e8' }, dark: {} });
  });

  it('recusa o que não é tema, formato novo demais e campos inválidos', () => {
    expect(parseTheme('texto').ok).toBe(false);
    const newer = parseTheme({ ...minimal, format: 2 });
    expect(!newer.ok && newer.errors[0]).toMatch(/versão mais nova/);
    const bad = parseTheme({
      ...minimal,
      id: 'Tem Espaço',
      colors: { light: { primary: 'red' }, dark: { background: 'url(javascript:alert(1))' } },
      radius: 9,
      font: 'comic-sans',
      homepage: 'http://inseguro.test',
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.length).toBeGreaterThanOrEqual(6);
  });

  it('ignora campos e cores desconhecidos, com aviso, e nunca aceita CSS', () => {
    const r = parseTheme({
      ...minimal,
      css: 'body{display:none}',
      colors: { light: { riskGolpe: '#00ff00' } },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.theme).not.toHaveProperty('css');
      expect(r.theme.colors.light).toEqual({});
      expect(r.warnings.join(' ')).toMatch(/css.*ignorado/);
      expect(r.warnings.join(' ')).toMatch(/riskGolpe/);
    }
  });

  it('só aceita logo de imagem e até o limite de tamanho', () => {
    expect(checkLogo(png(1000))).toBeNull();
    expect(checkLogo('data:image/svg+xml;base64,PHN2Zy8+')).toBeNull();
    expect(checkLogo('data:text/html;base64,PHNjcmlwdD4=')).toMatch(/PNG, JPEG/);
    expect(checkLogo('https://exemplo.test/logo.png')).toMatch(/PNG, JPEG/);
    expect(checkLogo(png(MAX_LOGO_BYTES + 10))).toMatch(/KB/);
    const r = parseTheme({ ...minimal, brand: { name: 'GM Imobiliária', logo: png(500) } });
    expect(r.ok && r.theme.brand?.name).toBe('GM Imobiliária');
  });

  it('avisa quando o contraste fica abaixo de 4,5:1', () => {
    expect(contrastWarnings({ foreground: '#999999', background: '#ffffff' }, 'light')).toHaveLength(1);
    expect(contrastWarnings({ primary: '#ffd400', primaryForeground: '#ffffff' }, 'dark')[0]).toMatch(
      /botões/,
    );
    expect(contrastWarnings({ foreground: '#111111', background: '#ffffff' }, 'light')).toEqual([]);
  });
});

describe('variáveis CSS', () => {
  const theme = parseTheme({
    ...minimal,
    colors: { light: { primary: '#0b5cad', sidebar: '#1f2329' }, dark: {} },
    radius: 0.375,
    font: 'serifada',
    brand: { logo: png(10), logoDark: 'data:image/svg+xml;base64,PHN2Zy8+' },
  });
  const t = (theme.ok && theme.theme) as ThemeManifest;

  it('só muda o que o tema define e calcula os textos que faltam', () => {
    const vars = themeCssVars(t, 'light');
    expect(vars['--primary']).toBe('#0b5cad');
    expect(vars['--primary-foreground']).toBe('#ffffff');
    expect(vars['--sidebar-foreground']).toBe('#ffffff');
    expect(vars['--radius']).toBe('0.375rem');
    expect(vars['--app-font']).toMatch(/serif/);
    expect(vars).not.toHaveProperty('--background');
    expect(themeCssVars(t, 'dark')).not.toHaveProperty('--primary');
  });

  it('completa a paleta nas prévias e escolhe a logo do modo', () => {
    const vars = themeCssVars(t, 'dark', { complete: true });
    expect(vars['--background']).toBe(DEFAULT_PALETTES.dark.background);
    expect(logoFor(t, 'dark')).toMatch(/svg/);
    expect(logoFor(t, 'light')).toMatch(/png/);
  });
});

describe('temas que vêm com o app', () => {
  const dir = path.resolve(import.meta.dirname, '..');
  const files = ['builtin', 'community'].flatMap((d) =>
    readdirSync(path.join(dir, d))
      .filter((f) => f.endsWith('.json'))
      .map((f) => path.join(d, f)),
  );

  it.each(files)('%s é válido, sem avisos e com contraste AA nos dois modos', (file) => {
    const r = parseTheme(JSON.parse(readFileSync(path.join(dir, file), 'utf8')));
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.warnings).toEqual([]);
    expect(path.basename(file, '.json')).toBe(r.theme.id);
    // Temas da galeria não levam logo nem nome de empresa: marca é só do tema da própria empresa.
    expect(r.theme.brand).toBeUndefined();
    expect(r.theme.license).toBeTruthy();
    for (const mode of ['light', 'dark'] as const) {
      const full = { ...DEFAULT_PALETTES[mode], ...r.theme.colors[mode] };
      expect(contrastWarnings(full, mode)).toEqual([]);
    }
  });

  it('carrega todos, sem ids repetidos, com o Padrão primeiro', () => {
    expect(BUNDLED_THEMES).toHaveLength(files.length);
    expect(new Set(BUNDLED_THEMES.map((t) => t.theme.id)).size).toBe(files.length);
    expect(BUNDLED_THEMES[0]!.theme.id).toBe('padrao');
    expect(BUNDLED_THEMES.some((t) => t.origin === 'comunidade')).toBe(true);
  });
});
