/**
 * Servidor próprio do Inspetor de E-mails: `node dist-server/server/standalone.js`.
 *
 * Serve o site (`dist/`), a API de e-mail (`/api/mail/*`) e a verificação de saúde
 * (`/api/health`). Feito para rodar em Docker atrás do Caddy (HTTPS), mas funciona sozinho.
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequestHandler } from './http/app.js';
import { reportServerError } from './http/error-log.js';
import { productionProblems, readHttpConfig } from './http/config.js';
import { readConfig } from './mail/config.js';
import { authConfigProblems, createAuthFromEnv } from './auth/from-env.js';
import { createAttemptsFromEnv } from './security/attempts.js';
import { createMailWatcher } from './mail/watch.js';

function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
      version?: string;
    };
    return pkg.version ?? 'desconhecida';
  } catch {
    return 'desconhecida';
  }
}

const http = readHttpConfig();
const mail = readConfig();
const version = process.env.APP_VERSION?.trim() || readVersion();

const problems = [...productionProblems(http, mail), ...authConfigProblems(process.env, http.production)];
if (problems.length) {
  console.error('O servidor não pode subir em produção:');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('Corrija o arquivo .env e tente de novo (veja .env.example).');
  process.exit(1);
}

// SEC-09: se o Redis ou o banco falharem, o contador segue na memória e o erro vai para o registro.
const attemptsError = (error: unknown) => reportServerError('contador de tentativas', error);
const busError = (error: unknown) => reportServerError('avisos da equipe (LISTEN/NOTIFY)', error);
const authSetup = await createAuthFromEnv(process.env, attemptsError, busError).catch((error: unknown) => {
  console.error('Não foi possível conectar ao banco de dados (DATABASE_URL):', (error as Error).message);
  process.exit(1);
});
if (authSetup?.ephemeralKey)
  console.warn(
    'APP_MASTER_KEY não definida: usando uma chave temporária (o segundo fator se perde ao reiniciar).',
  );

const attempts =
  authSetup?.attempts ??
  (await createAttemptsFromEnv(process.env, null, attemptsError).catch((error: unknown) => {
    console.error('Não foi possível conectar ao Redis (REDIS_URL):', (error as Error).message);
    process.exit(1);
  }));

// PLT-09: vigia de e-mail novo (IMAP IDLE), só com o login da equipe (contas guardadas no servidor).
const watcher = authSetup
  ? createMailWatcher(mail, { onError: (e) => reportServerError('vigia de e-mail novo', e, 'IMAP') })
  : undefined;

const handler = createRequestHandler({
  http,
  mail,
  version,
  attempts,
  ...(watcher ? { watcher } : {}),
  ...(authSetup ? { bus: authSetup.bus } : {}),
  auth: authSetup?.auth ?? null,
  log: (e) => {
    // A verificação de saúde roda a cada 30 s: registrar só quando falha.
    if (e.path === '/api/health' && e.status === 200) return;
    process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), ...e })}\n`);
  },
  // Trilha de segurança (ISO 27002 8.15): quem errou o código, bloqueios e pedidos de outro site.
  // Sem corpo, sem código digitado, sem cabeçalhos.
  securityLog: (e) => {
    process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), tipo: 'seguranca', ...e })}\n`);
  },
});

// Falhas fora de um pedido também vão para o registro, com código e sem dados pessoais.
process.on('unhandledRejection', (error) => {
  reportServerError('processo (promessa sem tratamento)', error);
});
process.on('uncaughtException', (error) => {
  reportServerError('processo (exceção sem tratamento)', error);
  process.exit(1);
});

const server = createServer((req, res) => void handler(req, res));
// IMAP/SMTP lentos podem levar até ~60 s (o mesmo limite das funções da Vercel).
server.requestTimeout = 90_000;
server.headersTimeout = 20_000;
server.keepAliveTimeout = 5_000;

server.listen(http.port, http.host, () => {
  const info = {
    t: new Date().toISOString(),
    msg: 'servidor no ar',
    version,
    port: http.port,
    production: http.production,
    accessCodeRequired: mail.requireAccessCode,
    login: authSetup ? { ligado: true, migracoes: authSetup.migrations } : { ligado: false },
    tentativas: attempts.kind,
    allowedHosts: mail.allowedHosts.length ? mail.allowedHosts : 'qualquer servidor público',
  };
  process.stdout.write(`${JSON.stringify(info)}\n`);
  if (!mail.allowedHosts.length) {
    console.warn(
      'Aviso: MAIL_ALLOWED_HOSTS está vazio; recomenda-se listar os servidores de e-mail da empresa.',
    );
  }
});

let closing = false;
function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), msg: 'encerrando', signal })}\n`);
  watcher?.close();
  server.close(
    () =>
      void Promise.allSettled([attempts.close(), authSetup?.bus.close(), authSetup?.db.close()]).finally(() =>
        process.exit(0),
      ),
  );
  server.closeIdleConnections();
  // Canais de eventos abertos: o navegador reconecta sozinho depois que o servidor voltar.
  setTimeout(() => server.closeAllConnections(), 2_000).unref();
  // Pedidos em andamento têm até 10 s para terminar.
  setTimeout(() => process.exit(0), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
