import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LAYOUT_KEY, LIST_WIDTH, reloadLayoutFromStorage, useLayoutStore } from '@/state/layout-store';
import { ResizableSplit } from './resizable-split';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness() {
  const { listWidth, setListWidth } = useLayoutStore();
  return (
    <ResizableSplit
      orientation="horizontal"
      first={<p>lista</p>}
      second={<p>leitura</p>}
      size={listWidth}
      min={LIST_WIDTH.min}
      max={LIST_WIDTH.max}
      defaultSize={LIST_WIDTH.default}
      onResize={setListWidth}
      label="Largura da lista de e-mails"
    />
  );
}

describe('painéis ajustáveis (PLT-02)', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    localStorage.clear();
    reloadLayoutFromStorage();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<Harness />));
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const sep = () => host.querySelector<HTMLElement>('[role="separator"]')!;
  const key = (k: string, shiftKey = false) =>
    act(() => {
      sep().dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true }));
    });

  it('divisória acessível: papel, nome, orientação e valores', () => {
    const s = sep();
    expect(s.getAttribute('aria-label')).toBe('Largura da lista de e-mails');
    expect(s.getAttribute('aria-orientation')).toBe('vertical');
    expect(s.getAttribute('aria-valuenow')).toBe(String(LIST_WIDTH.default));
    expect(s.getAttribute('aria-valuemin')).toBe(String(LIST_WIDTH.min));
    expect(s.tabIndex).toBe(0);
    expect(document.getElementById(s.getAttribute('aria-controls')!)?.style.width).toBe(
      `${LIST_WIDTH.default}px`,
    );
  });

  it('teclado: setas, Shift + setas, Home, End e Enter', () => {
    key('ArrowRight');
    expect(useLayoutStore.getState().listWidth).toBe(LIST_WIDTH.default + 16);
    key('ArrowLeft', true);
    expect(useLayoutStore.getState().listWidth).toBe(LIST_WIDTH.default + 16 - 64);
    key('End');
    expect(useLayoutStore.getState().listWidth).toBe(LIST_WIDTH.max);
    key('Home');
    expect(useLayoutStore.getState().listWidth).toBe(LIST_WIDTH.min);
    key('Enter');
    expect(useLayoutStore.getState().listWidth).toBe(LIST_WIDTH.default);
  });

  it('o tamanho fica lembrado neste navegador e respeita os limites', () => {
    key('End');
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!).listWidth).toBe(LIST_WIDTH.max);
    localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({ listWidth: 99999, readerPosition: 'bottom', grouped: false }),
    );
    reloadLayoutFromStorage();
    const s = useLayoutStore.getState();
    expect(s.listWidth).toBe(LIST_WIDTH.max);
    expect(s.readerPosition).toBe('bottom');
    expect(s.grouped).toBe(false);
  });

  it('valor salvo corrompido volta ao padrão', () => {
    localStorage.setItem(LAYOUT_KEY, '{quebrado');
    reloadLayoutFromStorage();
    expect(useLayoutStore.getState().listWidth).toBe(LIST_WIDTH.default);
    expect(useLayoutStore.getState().grouped).toBe(true);
  });

  it('arrastar com o mouse muda o tamanho; duplo clique volta ao padrão', () => {
    act(() => {
      sep().dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 400, bubbles: true }));
    });
    act(() => {
      sep().dispatchEvent(new MouseEvent('pointermove', { clientX: 480, bubbles: true }));
    });
    act(() => {
      sep().dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    });
    expect(useLayoutStore.getState().listWidth).toBe(LIST_WIDTH.default + 80);
    act(() => {
      sep().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(useLayoutStore.getState().listWidth).toBe(LIST_WIDTH.default);
  });
});
