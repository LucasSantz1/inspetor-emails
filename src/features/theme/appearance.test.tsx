import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useAppearanceStore } from '@/state/appearance-store';
import { BrandMark } from './brand-mark';
import { useApplyAppearance } from './use-appearance';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const logo = 'data:image/svg+xml;base64,PHN2Zy8+';

function Harness() {
  useApplyAppearance();
  return <BrandMark />;
}

describe('aplicação do tema na tela', () => {
  beforeAll(() => {
    window.matchMedia ??= (q: string) =>
      ({
        matches: false,
        media: q,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
  });

  it('mostra a logo e o nome da empresa, troca as cores e o título, e volta ao padrão', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => root.render(<Harness />));
    expect(el.textContent).toContain('Inspetor de E-mails');
    expect(el.querySelector('img')).toBeNull();

    await act(async () => {
      useAppearanceStore.getState().saveTheme({
        format: 1,
        id: 'gm',
        name: 'GM',
        colors: { light: { primary: '#0b5cad' }, dark: {} },
        brand: { name: 'GM Imobiliária', logo },
      });
    });
    expect(el.querySelector('img')?.getAttribute('alt')).toBe('Logo de GM Imobiliária');
    expect(el.textContent).toContain('GM Imobiliária');
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#0b5cad');
    expect(document.title).toBe('GM Imobiliária · Inspetor de E-mails');
    expect(document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href).toBe(logo);

    await act(async () => useAppearanceStore.getState().setActive('padrao'));
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('');
    expect(document.title).toBe('Inspetor de E-mails');
    root.unmount();
  });
});
