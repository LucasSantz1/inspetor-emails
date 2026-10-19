import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Tipos mínimos das funções da Vercel (Node), sem depender do pacote `@vercel/node`
 * (que traz dezenas de dependências só para tipos). A Vercel entrega o corpo já lido em
 * `body` e a rota dinâmica em `query`.
 */
export interface VercelRequest extends IncomingMessage {
  readonly query: Record<string, string | string[] | undefined>;
  readonly body: unknown;
}

export interface VercelResponse extends ServerResponse {
  status(code: number): VercelResponse;
  json(body: unknown): VercelResponse;
}
