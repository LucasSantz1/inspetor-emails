import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ViteDevServer } from 'vite';
import type * as HttpApp from './http/app.js';
import type * as AuthEnv from './auth/from-env.js';

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

/**
 * Em `npm run dev`, atende /api/* com o mesmo código do servidor próprio
 * (`server/http/app.ts`), sem Docker e sem a CLI da Vercel. O site continua com o Vite.
 */
/** Tira a senha de uma mensagem de erro que possa trazer a DATABASE_URL. */
const hidePassword = (text: string) => text.replace(/\/\/([^:/@\s]+):[^@\s]+@/g, '//$1:***@');

export function devMailApi(): Plugin {
  let cached: { mod: typeof HttpApp; handler: Handler; retryAt: number } | null = null;
  return {
    name: 'inspetor-dev-mail-api',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        void (async () => {
          const mod = (await server.ssrLoadModule('/server/http/app.ts')) as typeof HttpApp;
          if (cached?.mod !== mod || Date.now() > cached.retryAt) {
            // Com DATABASE_URL no .env.local, o login da equipe (Equipe, Trilha de auditoria)
            // também funciona no `npm run dev`. Banco fora do ar: o app segue no modo código de
            // acesso, avisa aqui no terminal e na tela, e tenta de novo a cada 30 s.
            const authMod = (await server.ssrLoadModule('/server/auth/from-env.ts')) as typeof AuthEnv;
            let setup: Awaited<ReturnType<typeof authMod.createAuthFromEnv>> = null;
            let loginOff: HttpApp.AppOptions['loginOff'];
            try {
              setup = await authMod.createAuthFromEnv();
              if (!setup) loginOff = { motivo: 'sem-banco' };
            } catch (error) {
              const detalhe = hidePassword(String((error as Error)?.message ?? error)).slice(0, 200);
              loginOff = { motivo: 'banco-indisponivel', detalhe };
              server.config.logger.warn(
                `[inspetor] Login da equipe desligado: não foi possível conectar ao banco (DATABASE_URL): ${detalhe}`,
              );
            }
            cached = {
              mod,
              handler: mod.createRequestHandler({
                serveSite: false,
                auth: setup?.auth ?? null,
                ...(setup ? { bus: setup.bus } : {}),
                ...(loginOff ? { loginOff } : {}),
              }),
              retryAt: loginOff?.motivo === 'banco-indisponivel' ? Date.now() + 30_000 : Infinity,
            };
          }
          await cached.handler(req, res);
        })().catch(next);
      });
    },
  };
}
