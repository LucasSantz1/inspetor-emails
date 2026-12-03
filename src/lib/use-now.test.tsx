import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useNow } from './use-now';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Prazo({ vence }: { vence: number }) {
  const now = useNow(1000);
  return <p>{vence <= now ? 'Vencido' : 'Ativo'}</p>;
}

describe('useNow', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T12:00:00Z'));
    host = document.createElement('div');
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it('um prazo vence na tela sem precisar de outra renderização', () => {
    act(() => root.render(<Prazo vence={Date.now() + 2500} />));
    expect(host.textContent).toBe('Ativo');
    act(() => vi.advanceTimersByTime(2000));
    expect(host.textContent).toBe('Ativo');
    act(() => vi.advanceTimersByTime(1000));
    expect(host.textContent).toBe('Vencido');
  });

  it('para o relógio ao sair da tela', () => {
    act(() => root.render(<Prazo vence={Date.now() + 5000} />));
    expect(vi.getTimerCount()).toBe(1);
    act(() => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    root = createRoot(host);
  });
});
