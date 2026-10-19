/**
 * Registro de erros do servidor (PLT-04): uma linha JSON por erro, com código de referência,
 * rota, tipo e mensagem sem dados pessoais. Nunca inclui corpo do pedido, senha, código de
 * acesso ou conteúdo de e-mail.
 */
import { buildErrorReport, createErrorRef } from '../../src/shared/error-report.js';

export type ErrorSink = (line: string) => void;

let sink: ErrorSink = (line) => process.stderr.write(`${line}\n`);

/** Troca o destino do registro (testes). Devolve o anterior. */
export function setErrorSink(next: ErrorSink): ErrorSink {
  const previous = sink;
  sink = next;
  return previous;
}

/** Registra um erro inesperado e devolve o código para mostrar à pessoa. */
export function reportServerError(onde: string, error: unknown, codigo?: string): string {
  const ref = createErrorRef('E');
  const report = buildErrorReport(ref, onde, error, codigo);
  try {
    sink(JSON.stringify({ t: new Date().toISOString(), tipo: 'erro', ...report }));
  } catch {
    /* o registro nunca derruba o pedido */
  }
  return ref;
}
