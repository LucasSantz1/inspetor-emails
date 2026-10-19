import path from 'node:path';
import type { ServerConfig } from '../mail/config.js';

/** Configuração do servidor próprio (Node), lida das variáveis de ambiente. */
export interface HttpConfig {
  readonly port: number;
  readonly host: string;
  /** Pasta do site gerado pelo Vite. */
  readonly staticDir: string;
  /** Confia no cabeçalho X-Forwarded-For (ligar só atrás de um proxy como o Caddy). */
  readonly trustProxy: boolean;
  /** Pedidos à API de e-mail por minuto e por endereço IP (0 desliga). */
  readonly rateLimitPerMinute: number;
  /** Tamanho máximo do corpo de um pedido à API. */
  readonly maxBodyBytes: number;
  readonly production: boolean;
}

const int = (value: string | undefined, fallback: number) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export function readHttpConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): HttpConfig {
  return {
    port: int(env.PORT, 3000),
    host: env.HOST?.trim() || '0.0.0.0',
    staticDir: path.resolve(cwd, env.STATIC_DIR?.trim() || 'dist'),
    trustProxy: env.TRUST_PROXY === 'true',
    rateLimitPerMinute: int(env.RATE_LIMIT_PER_MINUTE, 120),
    maxBodyBytes: int(env.MAX_BODY_BYTES, 6 * 1024 * 1024),
    production: env.NODE_ENV === 'production',
  };
}

/**
 * Problemas que impedem o servidor de subir em produção. Lista vazia = pode subir.
 * Melhor não subir do que subir aberto: sem código de acesso, qualquer pessoa usaria o servidor
 * para tentar senhas em contas de e-mail.
 */
export function productionProblems(http: HttpConfig, mail: ServerConfig): string[] {
  if (!http.production) return [];
  const problems: string[] = [];
  if (!mail.accessCode) problems.push('APP_ACCESS_CODE não foi definido.');
  else if (mail.accessCode.length < 12)
    problems.push('APP_ACCESS_CODE é curto demais: use pelo menos 12 caracteres.');
  if (!mail.requireAccessCode) problems.push('REQUIRE_ACCESS_CODE=false não é permitido em produção.');
  if (mail.allowPrivateHosts)
    problems.push('MAIL_ALLOW_PRIVATE_HOSTS=true é só para testes locais e não é permitido em produção.');
  return problems;
}
