// @vitest-environment node
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readConfig, type ServerConfig } from '../../mail/config.js';
import { createRequestHandler, type AppOptions } from '../app.js';
import { productionProblems, readHttpConfig, type HttpConfig } from '../config.js';
import { SECURITY_HEADERS } from '../headers.js';
import { createRateLimiter } from '../rate-limit.js';
import { resolveInside } from '../static.js';

const mail: ServerConfig = {
  accessCode: 'codigo-de-teste-123',
  requireAccessCode: true,
  allowedHosts: ['mail.exemplo.com.br'],
  allowPrivateHosts: false,
  crmAllowedHosts: [],
};

/** A API só aceita JSON declarado (força a checagem prévia do navegador em pedidos de outro site). */
const JSON_H = { 'content-type': 'application/json' };

let site: string;
let server: Server | null = null;

function httpConfig(overrides: Partial<HttpConfig> = {}): HttpConfig {
  return {
    port: 0,
    host: '127.0.0.1',
    staticDir: site,
    trustProxy: false,
    rateLimitPerMinute: 100,
    maxBodyBytes: 1024,
    production: true,
    ...overrides,
  };
}

async function start(options: AppOptions = {}): Promise<string> {
  const handler = createRequestHandler({ http: httpConfig(), mail, version: '9.9.9', ...options });
  server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

beforeEach(() => {
  site = mkdtempSync(path.join(tmpdir(), 'inspetor-site-'));
  mkdirSync(path.join(site, 'assets'));
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>Inspetor</title>');
  writeFileSync(path.join(site, 'assets', 'app-abc123.js'), 'console.log(1)');
});

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
  rmSync(site, { recursive: true, force: true });
});

describe('servidor próprio · site', () => {
  it('serve o index.html com os cabeçalhos de segurança e sem cache', async () => {
    const base = await start();
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) expect(res.headers.get(name)).toBe(value);
    expect(await res.text()).toContain('Inspetor');
  });

  it('guarda em cache para sempre os arquivos de /assets', async () => {
    const base = await start();
    const res = await fetch(`${base}/assets/app-abc123.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(res.headers.get('cache-control')).toContain('immutable');
  });

  it('devolve o app para rotas da página única e 404 para arquivo que não existe', async () => {
    const base = await start();
    expect(await (await fetch(`${base}/caixa/entrada`)).text()).toContain('Inspetor');
    expect((await fetch(`${base}/assets/nao-existe.js`)).status).toBe(404);
  });

  it('não deixa sair da pasta do site', () => {
    expect(resolveInside(site, '/../../etc/passwd')).toBe(path.join(site, 'etc/passwd'));
    expect(resolveInside(site, '/%2e%2e/%2e%2e/etc/passwd')).toBe(path.join(site, 'etc/passwd'));
    expect(resolveInside(site, '/..%5c..%5cwindows')).toBeNull();
    expect(resolveInside(site, '/arquivo%00.js')).toBeNull();
    expect(resolveInside(site, '/%E0%A4%A')).toBeNull();
  });

  it('recusa métodos de escrita fora da API', async () => {
    const base = await start();
    expect((await fetch(`${base}/`, { method: 'POST' })).status).toBe(405);
  });
});

describe('servidor próprio · API', () => {
  it('responde à verificação de saúde sem expor configuração', async () => {
    const base = await start();
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.version).toBe('9.9.9');
    expect(JSON.stringify(body)).not.toContain('codigo-de-teste');
  });

  it('diz por que o login da equipe está desligado (sem banco ou banco fora do ar)', async () => {
    let base = await start();
    expect(((await (await fetch(`${base}/api/health`)).json()) as { login: string }).login).toBe('sem-banco');
    expect(await (await fetch(`${base}/api/auth/status`)).json()).toEqual({
      ok: true,
      data: { mode: 'codigo', motivo: 'sem-banco' },
    });
    await new Promise<void>((r) => server!.close(() => r()));
    base = await start({ loginOff: { motivo: 'banco-indisponivel', detalhe: 'connect ECONNREFUSED' } });
    expect(((await (await fetch(`${base}/api/auth/status`)).json()) as { data: unknown }).data).toEqual({
      mode: 'codigo',
      motivo: 'banco-indisponivel',
      detalhe: 'connect ECONNREFUSED',
    });
  });

  it('exige o código de acesso nas rotas de e-mail', async () => {
    const base = await start();
    const res = await fetch(`${base}/api/mail/verify`, { method: 'POST', headers: JSON_H, body: '{}' });
    expect(res.status).toBe(401);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('ACCESS_DENIED');
  });

  it('atende as integrações com CRM com o mesmo código de acesso', async () => {
    const base = await start();
    const denied = await fetch(`${base}/api/crm/test`, { method: 'POST', headers: JSON_H, body: '{}' });
    expect(denied.status).toBe(401);
    const invalid = await fetch(`${base}/api/crm/test`, {
      method: 'POST',
      headers: { ...JSON_H, 'x-access-code': mail.accessCode! },
      body: JSON.stringify({ connection: { provider: 'salesforce' } }),
    });
    expect(invalid.status).toBe(400);
    expect(((await invalid.json()) as { error: { code: string } }).error.code).toBe('NOT_SUPPORTED');
  });

  it('valida o corpo com o mesmo núcleo da Vercel', async () => {
    const base = await start();
    const res = await fetch(`${base}/api/mail/verify`, {
      method: 'POST',
      headers: { ...JSON_H, 'x-access-code': mail.accessCode! },
      body: JSON.stringify({ account: {} }),
    });
    expect(res.status).toBe(400);
  });

  it('recusa JSON inválido, corpo grande demais e rotas desconhecidas', async () => {
    const base = await start();
    const headers = { ...JSON_H, 'x-access-code': mail.accessCode! };
    expect((await fetch(`${base}/api/mail/verify`, { method: 'POST', headers, body: '{x' })).status).toBe(
      400,
    );
    const big = JSON.stringify({ texto: 'a'.repeat(5000) });
    expect((await fetch(`${base}/api/mail/verify`, { method: 'POST', headers, body: big })).status).toBe(413);
    expect(
      (await fetch(`${base}/api/mail/apagar-tudo`, { method: 'POST', headers, body: '{}' })).status,
    ).toBe(400);
    expect((await fetch(`${base}/api/outra-coisa`)).status).toBe(404);
  });

  it('limita pedidos por minuto e avisa quanto esperar', async () => {
    const base = await start({ limiter: createRateLimiter(2) });
    const call = () => fetch(`${base}/api/mail/verify`, { method: 'POST', headers: JSON_H, body: '{}' });
    expect((await call()).status).toBe(401);
    expect((await call()).status).toBe(401);
    const blocked = await call();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('registra cada pedido sem query string nem corpo', async () => {
    const entries: { path: string; status: number }[] = [];
    const base = await start({ log: (e) => entries.push(e) });
    await fetch(`${base}/api/health?segredo=1`);
    expect(entries).toEqual([expect.objectContaining({ path: '/api/health', status: 200 })]);
  });

  it('pode servir só a API (modo do npm run dev)', async () => {
    const base = await start({ serveSite: false });
    expect((await fetch(`${base}/`)).status).toBe(404);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });
});

describe('servidor próprio · configuração', () => {
  it('lê as variáveis com valores padrão seguros', () => {
    const cfg = readHttpConfig({ NODE_ENV: 'production' }, '/app');
    expect(cfg).toMatchObject({ port: 3000, host: '0.0.0.0', staticDir: '/app/dist', trustProxy: false });
    expect(cfg.rateLimitPerMinute).toBe(120);
    expect(readHttpConfig({ PORT: 'abc', RATE_LIMIT_PER_MINUTE: '0' }).port).toBe(3000);
    expect(readHttpConfig({ RATE_LIMIT_PER_MINUTE: '0' }).rateLimitPerMinute).toBe(0);
  });

  it('não sobe em produção sem código de acesso, com código curto ou com rede interna liberada', () => {
    const prod = httpConfig({ production: true });
    expect(productionProblems(prod, mail)).toEqual([]);
    expect(productionProblems(prod, { ...mail, accessCode: null })).toHaveLength(1);
    expect(productionProblems(prod, { ...mail, accessCode: 'curto' })[0]).toMatch(/curto/);
    expect(productionProblems(prod, { ...mail, requireAccessCode: false })).toHaveLength(1);
    expect(productionProblems(prod, { ...mail, allowPrivateHosts: true })[0]).toMatch(
      /MAIL_ALLOW_PRIVATE_HOSTS/,
    );
    expect(productionProblems(httpConfig({ production: false }), { ...mail, accessCode: null })).toEqual([]);
  });

  it('exige o código de acesso por padrão em produção, no servidor próprio e na Vercel', () => {
    expect(readConfig({ NODE_ENV: 'production' }).requireAccessCode).toBe(true);
    expect(readConfig({ VERCEL: '1' }).requireAccessCode).toBe(true);
    expect(readConfig({ NODE_ENV: 'development' }).requireAccessCode).toBe(false);
  });

  it('usa os mesmos cabeçalhos de segurança do vercel.json', () => {
    const vercel = JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, '../../../vercel.json'), 'utf8'),
    ) as {
      headers: { source: string; headers: { key: string; value: string }[] }[];
    };
    const all = vercel.headers.find((h) => h.source === '/(.*)')!.headers;
    expect(Object.fromEntries(all.map((h) => [h.key, h.value]))).toEqual(SECURITY_HEADERS);
  });
});

describe('limite de pedidos', () => {
  it('libera de novo depois de um minuto e respeita o desligamento', async () => {
    let now = 0;
    const limiter = createRateLimiter(1, () => now);
    expect(await limiter.hit('a')).toBe(0);
    expect(await limiter.hit('a')).toBe(60);
    expect(await limiter.hit('b')).toBe(0);
    now = 60_000;
    expect(await limiter.hit('a')).toBe(0);
    expect(await createRateLimiter(0).hit('a')).toBe(0);
  });

  it('não cresce sem limite de memória', async () => {
    let now = 0;
    const limiter = createRateLimiter(1, () => now, 3);
    for (const k of ['a', 'b', 'c', 'd']) await limiter.hit(k);
    now = 1;
    expect(await limiter.hit('d')).toBeGreaterThan(0);
  });
});
