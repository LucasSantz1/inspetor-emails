import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportClientError, supportText, type ClientErrorReport } from '@/lib/error-report';

interface Props {
  children: ReactNode;
  /** Onde a tela está (vai para o relatório). */
  onde?: string;
  /** `page`: tela inteira. `section`: só um pedaço da tela (o resto do app continua). */
  variant?: 'page' | 'section';
  /** Quando muda (ex.: outro e-mail selecionado), a área tenta de novo. */
  resetKey?: unknown;
}

interface State {
  failed: boolean;
  report: ClientErrorReport | null;
  copied: boolean;
  resetKey: unknown;
}

/**
 * Tela de erro amigável (PLT-04): explica em português, mostra um código para o suporte e
 * nunca exibe a mensagem técnica crua (que pode conter trechos de e-mail).
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false, report: null, copied: false, resetKey: this.props.resetKey };

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey !== state.resetKey)
      return { failed: false, report: null, copied: false, resetKey: props.resetKey };
    return null;
  }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    const where = /\n\s*at (\w+)/.exec(info.componentStack ?? '')?.[1];
    const report = reportClientError(`${this.props.onde ?? 'tela'}${where ? ` › ${where}` : ''}`, error);
    this.setState({ report });
  }

  private copy = async () => {
    if (!this.state.report) return;
    try {
      await navigator.clipboard.writeText(supportText(this.state.report));
      this.setState({ copied: true });
    } catch {
      /* sem permissão para a área de transferência: o código continua visível */
    }
  };

  override render() {
    const { failed, report, copied } = this.state;
    if (!failed) return this.props.children;
    const section = this.props.variant === 'section';
    return (
      <div
        role="alert"
        className={
          section
            ? 'flex flex-col items-start gap-3 rounded-xl border border-dashed p-6 text-sm'
            : 'flex h-full min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center'
        }
      >
        <h1 className={section ? 'text-base font-semibold' : 'text-xl font-semibold'}>
          {section ? 'Não foi possível mostrar esta parte.' : 'Algo deu errado nesta tela.'}
        </h1>
        <p className="text-muted-foreground max-w-md">
          Seus e-mails, contas e pastas continuam salvos neste navegador.{' '}
          {section ? 'Escolha outro item ou recarregue o app.' : 'Recarregue para continuar.'} Se acontecer de
          novo, envie ao suporte o código abaixo.
        </p>
        <p className="font-mono text-sm">
          Código: <strong>{report?.ref ?? '…'}</strong>
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium"
            onClick={() => location.reload()}
          >
            Recarregar o app
          </button>
          <button
            type="button"
            className="rounded-md border px-4 py-2 text-sm font-medium"
            onClick={() => void this.copy()}
          >
            {copied ? 'Detalhes copiados' : 'Copiar detalhes para o suporte'}
          </button>
        </div>
      </div>
    );
  }
}
