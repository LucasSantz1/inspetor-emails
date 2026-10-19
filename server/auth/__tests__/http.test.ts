// @vitest-environment node
/**
 * Login pela API HTTP: cookie seguro, API de e-mail exigindo sessão, pedidos de outro site
 * recusados e primeiro acesso protegido pelo código da instalação.
 */
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Db } from '../../db/db.js';
import { createRequestHandler } from '../../http/app.js';
import type { ServerConfig } from '../../mail/config.js';
import { createAuthService } from '../service.js';
import { testDb } from './pglite.js';

const mail: ServerConfig = {
  accessCode: 'codigo-da-instalacao-123',
  requireAccessCode: true,
  allowedHosts: [],
  allowPrivateHosts: false,
  crmAllowedHosts: [],
};
const JSON_H = { 'content-type': 'application/json' };
let server: Server;
let base: string;
let db: Db;

beforeEach(async () => {
  ({ db } = await testDb());
  const auth = createAuthService(db, {
    masterKey: randomBytes(32),
    passwordParams: { N: 1024, r: 8, p: 1, keylen: 64 },
  });
  const handler = createRequestHandler({
    http: {
      port: 0,
      host: '127.0.0.1',
      staticDir: '/nao-existe',
      trustProxy: false,
      rateLimitPerMinute: 1000,
      maxBodyBytes: 1024 * 1024,
      production: true,
    },
    mail,
    serveSite: false,
    auth,
  });
  server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, { method: 'POST', headers: { ...JSON_H, ...headers }, body: JSON.stringify(body) });

const SETUP = {
  empresa: 'Exemplo',
  nome: 'Paula',
  usuario: 'paula',
  senha: 'cavalo azul bateria grampo',
};

it('status mostra o modo login e o primeiro acesso', async () => {
  const r = (await (await fetch(`${base}/api/auth/status`)).json()) as { data: unknown };
  expect(r.data).toEqual({ mode: 'login', needsSetup: true, user: null });
});

it('primeiro acesso exige o código da instalação e devolve cookie __Host- HttpOnly, Secure, SameSite=Strict', async () => {
  expect((await post('/api/auth/setup', { ...SETUP, codigo: 'errado' })).status).toBe(403);
  const res = await post('/api/auth/setup', { ...SETUP, codigo: mail.accessCode });
  expect(res.status).toBe(200);
  const cookie = res.headers.get('set-cookie')!;
  expect(cookie).toMatch(/^__Host-inspetor_sessao=[\w-]{40,};/);
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('Secure');
  expect(cookie).toContain('SameSite=Strict');
  expect(cookie).toContain('Path=/');
  const token = cookie.split(';')[0]!;
  const status = (await (await fetch(`${base}/api/auth/status`, { headers: { cookie: token } })).json()) as {
    data: { user: unknown };
  };
  expect(status.data.user).toMatchObject({ nome: 'Paula', cargo: 'admin', empresa: 'Exemplo' });
  // o token nunca aparece no corpo da resposta
  expect(JSON.stringify(status)).not.toContain(token.split('=')[1]);
});

it('API de e-mail e de CRM exigem sessão; o código de acesso sozinho não serve mais', async () => {
  const noSession = await post('/api/mail/verify', {}, { 'x-access-code': mail.accessCode! });
  expect(noSession.status).toBe(401);
  expect(((await noSession.json()) as { error: { code: string } }).error.code).toBe('LOGIN_REQUIRED');
  expect((await post('/api/crm/test', {})).status).toBe(401);

  const res = await post('/api/auth/setup', { ...SETUP, codigo: mail.accessCode });
  const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
  const withSession = await post('/api/mail/verify', {}, { cookie });
  expect(withSession.status).toBe(400); // passou do login; falhou só na validação do corpo
});

it('login de outro site é recusado (CSRF) e corpo que não é JSON também', async () => {
  await post('/api/auth/setup', { ...SETUP, codigo: mail.accessCode });
  const cross = await post(
    '/api/auth/login',
    { usuario: SETUP.usuario, senha: SETUP.senha },
    { 'sec-fetch-site': 'cross-site' },
  );
  expect(cross.status).toBe(403);
  const form = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify({ usuario: SETUP.usuario, senha: SETUP.senha }),
  });
  expect(form.status).toBe(415);
});

it('sair apaga o cookie e encerra a sessão no servidor', async () => {
  const res = await post('/api/auth/setup', { ...SETUP, codigo: mail.accessCode });
  const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
  const out = await post('/api/auth/logout', {}, { cookie });
  expect(out.headers.get('set-cookie')).toContain('Max-Age=0');
  const status = (await (await fetch(`${base}/api/auth/status`, { headers: { cookie } })).json()) as {
    data: { user: unknown };
  };
  expect(status.data.user).toBeNull();
});

it('rotas de administrador exigem sessão', async () => {
  expect((await post('/api/auth/equipe', {})).status).toBe(401);
  expect((await post('/api/auth/equipe-criar', { nome: 'X', usuario: 'xx1', cargo: 'admin' })).status).toBe(
    401,
  );
});

it('com senha temporária só dá para criar a própria senha: e-mail, CRM e equipe ficam fechados', async () => {
  const setup = await post('/api/auth/setup', { ...SETUP, codigo: mail.accessCode });
  const admin = setup.headers.get('set-cookie')!.split(';')[0]!;
  const created = (await (
    await post(
      '/api/auth/equipe-criar',
      { nome: 'Rui', usuario: 'rui', cargo: 'corretor' },
      { cookie: admin },
    )
  ).json()) as { data: { senhaTemporaria: string } };
  const temp = created.data.senhaTemporaria;

  const login = await post('/api/auth/login', { usuario: 'rui', senha: temp });
  const rui = login.headers.get('set-cookie')!.split(';')[0]!;
  const status = (await (await fetch(`${base}/api/auth/status`, { headers: { cookie: rui } })).json()) as {
    data: { user: { trocarSenha: boolean } };
  };
  expect(status.data.user.trocarSenha).toBe(true);
  const mailRes = await post('/api/mail/verify', {}, { cookie: rui });
  expect(mailRes.status).toBe(403);
  expect(((await mailRes.json()) as { error: { code: string } }).error.code).toBe('TROCAR_SENHA');
  expect((await post('/api/crm/test', {}, { cookie: rui })).status).toBe(403);
  expect((await post('/api/auth/2fa-iniciar', {}, { cookie: rui })).status).toBe(403);

  expect(
    (await post('/api/auth/senha-inicial', { nova: 'janela verde café 42' }, { cookie: rui })).status,
  ).toBe(200);
  expect((await post('/api/mail/verify', {}, { cookie: rui })).status).toBe(400); // liberado
});
