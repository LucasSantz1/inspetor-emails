import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { inspectedFrom } from '@/test/fixtures';
import { useLayoutStore } from '@/state/layout-store';
import { useViewStore } from '@/state/view-store';
import { MessagesView } from './messages-view';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let el: HTMLDivElement;
beforeEach(() => {
  // Tela larga: lista e leitura lado a lado.
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: true,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  }));
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  useLayoutStore.setState({ grouped: false });
  useViewStore.setState({ selectedEmailId: null, query: '', levelFilter: 'all' });
});
afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
});

const rows = () => document.querySelectorAll('[data-email-id]').length;

describe('lista com muitas mensagens (PLT-10)', () => {
  it('desenha em páginas: as primeiras na hora, o resto quando a pessoa chega lá', async () => {
    const emails = inspectedFrom(
      Array.from({ length: 300 }, (_, i) => ({
        from: `c${i}@cliente.com.br`,
        subject: `Assunto ${i}`,
        text: 'x',
      })),
    );
    await act(async () => root.render(<MessagesView emails={emails} />));
    expect(rows()).toBe(120);
    expect(document.body.textContent).toContain('300 e-mails');
    const more = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Mostrar mais'),
    )!;
    expect(more.textContent).toContain('180 restantes');
    await act(async () => more.click());
    expect(rows()).toBe(240);

    // Selecionar (teclado, busca, aviso) uma mensagem lá do fim também a desenha.
    const drawn = new Set(
      [...document.querySelectorAll<HTMLElement>('[data-email-id]')].map((b) => b.dataset.emailId),
    );
    const far = emails.find((e) => !drawn.has(e.id))!;
    await act(async () => useViewStore.getState().selectEmail(far.id));
    expect(document.querySelector(`[data-email-id="${far.id}"]`)).not.toBeNull();
  });
});
