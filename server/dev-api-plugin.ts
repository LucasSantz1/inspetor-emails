import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ViteDevServer } from 'vite';
import type * as HttpApp from './http/app.js';
import type * as AuthEnv from './auth/from-env.js';

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

/**
 * Em `npm run dev`, atende /api/* com o mesmo código do servidor próprio
 * (`server/http/app.ts`), sem Docker e sem a CLI da Vercel. O site continua com o Vite.
 */
export function devMailApi(): Plugin {
  let cached: { mod: typeof HttpApp; handler: Handler } | null = null;
  return {
    name: 'inspetor-dev-mail-api',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        void (async () => {
          const mod = (await server.ssrLoadModule('/server/http/app.ts')) as typeof HttpApp;
          if (cached?.mod !== mod) {
            // Com DATABASE_URL no .env.local, o login da equipe também funciona no `npm run dev`.
            const authMod = (await server.ssrLoadModule('/server/auth/from-env.ts')) as typeof AuthEnv;
            const setup = await authMod.createAuthFromEnv();
            cached = {
              mod,
              handler: mod.createRequestHandler({ serveSite: false, auth: setup?.auth ?? null }),
            };
          }
          await cached.handler(req, res);
        })().catch(next);
      });
    },
  };
}
