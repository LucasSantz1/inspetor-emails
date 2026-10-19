/**
 * Erros do navegador com contexto e sem dados pessoais (PLT-04).
 *
 * Guarda na memória os últimos erros (nada vai para fora do navegador) e registra no console
 * em JSON. A tela de erro mostra o código e permite copiar os detalhes técnicos para o suporte.
 */
import { buildErrorReport, createErrorRef, type ErrorReport } from '@/shared/error-report';

export interface ClientErrorReport extends ErrorReport {
  readonly versao: string;
  readonly quando: string;
}

const MAX_KEPT = 20;
const recent: ClientErrorReport[] = [];

export function reportClientError(onde: string, error: unknown): ClientErrorReport {
  const report: ClientErrorReport = {
    ...buildErrorReport(createErrorRef('C'), onde, error),
    versao: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev',
    quando: new Date().toISOString(),
  };
  recent.push(report);
  if (recent.length > MAX_KEPT) recent.shift();
  console.error(JSON.stringify({ tipo: 'erro', ...report }));
  return report;
}

export function recentClientErrors(): readonly ClientErrorReport[] {
  return [...recent];
}

/** Texto para colar no chamado de suporte: só código, versão, navegador e onde quebrou. */
export function supportText(report: ClientErrorReport): string {
  const browser =
    typeof navigator === 'undefined' ? '' : navigator.userAgent.replace(/\s+/g, ' ').slice(0, 160);
  return [
    `Código: ${report.ref}`,
    `Versão: ${report.versao}`,
    `Quando: ${report.quando}`,
    `Onde: ${report.onde}`,
    `Erro: ${report.classe}${report.mensagem ? ` · ${report.mensagem}` : ''}`,
    ...(report.pilha.length ? ['Pilha:', ...report.pilha.map((f) => `  ${f}`)] : []),
    ...(browser ? [`Navegador: ${browser}`] : []),
  ].join('\n');
}

let installed = false;

/** Erros fora da árvore do React (eventos, promessas) também ganham código e registro. */
export function installGlobalErrorHandlers(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => {
    reportClientError('janela', e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    reportClientError('promessa sem tratamento', e.reason);
  });
}
