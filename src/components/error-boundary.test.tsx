import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { recentClientErrors, supportText } from '@/lib/error-report';
import { ErrorBoundary } from './error-boundary';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Boom({ when }: { when: boolean }): React.ReactNode {
  if (when) throw new Error('Falha ao mostrar "Proposta do apto 302" de joao@cliente.com.br');
  return <p>conteúdo ok</p>;
}

describe('tela de erro amigável (PLT-04)', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it('mostra código e explicação, nunca a mensagem técnica crua', () => {
    act(() =>
      root.render(
        <ErrorBoundary onde="app">
          <Boom when />
        </ErrorBoundary>,
      ),
    );
    const text = host.textContent ?? '';
    expect(text).toContain('Algo deu errado nesta tela');
    expect(text).toMatch(/Código: C-[0-9A-F]{8}/);
    expect(text).toContain('continuam salvos neste navegador');
    expect(text).not.toContain('joao@');
    expect(text).not.toContain('Proposta');
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('o relatório para o suporte tem código, versão e onde quebrou, sem dados pessoais', () => {
    act(() =>
      root.render(
        <ErrorBoundary onde="leitura do e-mail">
          <Boom when />
        </ErrorBoundary>,
      ),
    );
    const report = recentClientErrors().at(-1)!;
    const text = supportText(report);
    expect(text).toContain(`Código: ${report.ref}`);
    expect(text).toMatch(/Versão: \S+/);
    expect(text).toContain('Onde: leitura do e-mail');
    expect(text).not.toMatch(/joao|cliente\.com|Proposta/);
    // registro no console em JSON, também limpo
    const logged = (console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls
      .map((c) => String(c[0]))
      .find((l) => l.includes(report.ref))!;
    expect(JSON.parse(logged)).toMatchObject({ tipo: 'erro', ref: report.ref });
    expect(logged).not.toContain('joao@');
  });

  it('erro numa área não derruba o resto e volta ao trocar de item', () => {
    const render = (broken: boolean, key: string) =>
      act(() =>
        root.render(
          <div>
            <p>lista continua</p>
            <ErrorBoundary onde="leitura" variant="section" resetKey={key}>
              <Boom when={broken} />
            </ErrorBoundary>
          </div>,
        ),
      );
    render(true, 'email-1');
    expect(host.textContent).toContain('lista continua');
    expect(host.textContent).toContain('Não foi possível mostrar esta parte');
    render(false, 'email-2');
    expect(host.textContent).toContain('conteúdo ok');
  });
});
