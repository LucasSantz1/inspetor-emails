// @vitest-environment node
/**
 * Testes de segurança do servidor: cada caso é um ataque conhecido que precisa falhar.
 * Referências: OWASP Top 10:2025 e ASVS 5.0 (nível 2). Ao corrigir uma falha nova, acrescente
 * aqui o caso que a reproduz.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ServerConfig } from '../../mail/config.js';
import { createHttpClient } from '../../crm/http.js';
import { isPrivateAddress, resolveEndpoint } from '../../mail/guard.js';
import { handleMailRequest } from '../../mail/handlers.js';
import { handleCrmRequest } from '../../crm/handlers.js';
import { buildMessage } from '../../mail/smtp.js';
import { createRequestHandler, type AppOptions, type SecurityEvent } from '../../http/app.js';
import type { HttpConfig } from '../../http/config.js';
import { resolveInside } from '../../http/static.js';
import { createAccessGate, sameSecret } from '../access-gate.js';
import { isBlockedAddress } from '../ip-ranges.js';
import { apiRequestProblem, clientIp } from '../request-guard.js';

const CODE = 'codigo-de-teste-seguro-123';
const mail: ServerConfig = {
  accessCode: CODE,
  requireAccessCode: true,
  allowedHosts: [],
  allowPrivateHosts: false,
  crmAllowedHosts: [],
};
const JSON_H = { 'content-type': 'application/json' };

let site: string;
let server: Server | null = null;

async function start(options: AppOptions = {}, http: Partial<HttpConfig> = {}): Promise<string> {
  const handler = createRequestHandler({
    http: {
      port: 0,
      host: '127.0.0.1',
      staticDir: site,
      trustProxy: false,
      rateLimitPerMinute: 1000,
      maxBodyBytes: 64 * 1024,
      production: true,
      ...http,
    },
    mail,
    ...options,
  });
  server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

beforeEach(() => {
  site = mkdtempSync(path.join(tmpdir(), 'inspetor-sec-'));
  mkdirSync(path.join(site, 'assets'));
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>x</title>');
  writeFileSync(path.join(site, 'assets', 'app.js'), '1');
  writeFileSync(path.join(site, 'assets', 'app.js.map'), '{"sources":["segredo.ts"]}');
});

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
  rmSync(site, { recursive: true, force: true });
});

describe('A07 · força bruta no código de acesso', () => {
  it('bloqueia o IP depois de 10 erros em 15 minutos, mesmo que acerte depois', async () => {
    let t = 0;
    const gate = createAccessGate({ accessCode: CODE, required: true, now: () => t });
    for (let i = 0; i < 9; i++)
      expect(await gate.check('1.2.3.4', `errado-${i}`)).toMatchObject({ status: 401 });
    expect(await gate.check('1.2.3.4', 'errado-10')).toMatchObject({ status: 401 });
    const blocked = await gate.check('1.2.3.4', CODE);
    expect(blocked).toMatchObject({ ok: false, status: 429, event: 'bloqueado' });
    if (!blocked.ok) expect(blocked.retryAfter).toBe(900);
    // Outro IP continua livre.
    expect(await gate.check('5.6.7.8', CODE)).toEqual({ ok: true });
    t += 15 * 60_000 + 1;
    expect(await gate.check('1.2.3.4', CODE)).toEqual({ ok: true });
  });

  it('acertar zera as falhas; erros antigos saem da janela', async () => {
    let t = 0;
    const gate = createAccessGate({ accessCode: CODE, required: true, now: () => t });
    for (let i = 0; i < 9; i++) await gate.check('ip', 'x');
    expect(await gate.check('ip', CODE)).toEqual({ ok: true });
    for (let i = 0; i < 9; i++) await gate.check('ip', 'x');
    t += 16 * 60_000;
    expect(await gate.check('ip', 'x')).toMatchObject({ status: 401 });
  });

  it('não guarda IPs sem limite (memória) e nunca solta um bloqueado para abrir espaço', async () => {
    const gate = createAccessGate({ accessCode: CODE, required: true, maxTracked: 50, maxFailures: 2 });
    await gate.check('alvo', 'x');
    await gate.check('alvo', 'x');
    for (let i = 0; i < 500; i++) await gate.check(`ip-${i}`, 'x');
    expect(await gate.check('alvo', CODE)).toMatchObject({ status: 429 });
  });

  it('compara em tempo constante sem depender do tamanho', () => {
    expect(sameSecret(CODE, CODE)).toBe(true);
    expect(sameSecret('a', CODE)).toBe(false);
    expect(sameSecret(`${CODE}x`, CODE)).toBe(false);
    expect(sameSecret('', CODE)).toBe(false);
  });

  it('no servidor: 10 erros viram 429 com Retry-After e geram evento sem o código digitado', async () => {
    const events: SecurityEvent[] = [];
    const base = await start({ securityLog: (e) => events.push(e) });
    const post = (code: string) =>
      fetch(`${base}/api/mail/verify`, {
        method: 'POST',
        headers: { ...JSON_H, 'x-access-code': code },
        body: '{}',
      });
    for (let i = 0; i < 10; i++) expect((await post(`tentativa-${i}`)).status).toBe(401);
    const res = await post(CODE);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(events.map((e) => e.event)).toContain('bloqueado');
    expect(JSON.stringify(events)).not.toContain('tentativa-');
  });
});

describe('A05/A01 · pedidos forjados e de outro site', () => {
  it('só aceita JSON declarado e recusa outro site', () => {
    expect(apiRequestProblem('POST', { 'content-type': 'text/plain' })).toMatchObject({ status: 415 });
    expect(apiRequestProblem('POST', {})).toMatchObject({ status: 415 });
    expect(apiRequestProblem('POST', { ...JSON_H, 'sec-fetch-site': 'cross-site' })).toMatchObject({
      status: 403,
    });
    expect(
      apiRequestProblem('POST', { ...JSON_H, origin: 'https://golpe.com', host: 'inspetor.empresa.com' }),
    ).toMatchObject({
      status: 403,
    });
    expect(apiRequestProblem('POST', { ...JSON_H, origin: 'null', host: 'x' })).toMatchObject({
      status: 403,
    });
    expect(
      apiRequestProblem('POST', {
        ...JSON_H,
        origin: 'https://inspetor.empresa.com',
        host: 'inspetor.empresa.com',
      }),
    ).toBeNull();
    expect(
      apiRequestProblem('POST', {
        'content-type': 'application/json; charset=utf-8',
        'sec-fetch-site': 'same-origin',
      }),
    ).toBeNull();
  });

  it('no servidor: POST "simples" de outra página não chega aos handlers', async () => {
    const base = await start();
    const simple = await fetch(`${base}/api/crm/test`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain', 'x-access-code': CODE },
      body: '{"connection":{"provider":"custom"}}',
    });
    expect(simple.status).toBe(415);
    const cross = await fetch(`${base}/api/mail/send`, {
      method: 'POST',
      headers: { ...JSON_H, 'x-access-code': CODE, 'sec-fetch-site': 'cross-site' },
      body: '{}',
    });
    expect(cross.status).toBe(403);
  });

  it('nomes do protótipo não são operações (antes /api/mail/constructor devolvia o corpo)', async () => {
    for (const op of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
      const m = await handleMailRequest(op, 'POST', { eco: 'x' }, CODE, mail);
      expect(m.status, op).toBe(400);
      expect(JSON.stringify(m.body)).not.toContain('eco');
      const c = await handleCrmRequest(op, 'POST', { eco: 'x' }, CODE, mail);
      expect(c.status, op).toBe(400);
    }
  });
});

describe('Limite de pedidos e IP real', () => {
  it('usa o último X-Forwarded-For (o do proxy), não o que o cliente inventa', () => {
    const req = (xff: string) => ({
      headers: { 'x-forwarded-for': xff },
      socket: { remoteAddress: '172.18.0.2' },
    });
    expect(clientIp(req('6.6.6.6, 200.1.2.3') as never, true)).toBe('200.1.2.3');
    expect(clientIp(req('nao-e-ip') as never, true)).toBe('172.18.0.2');
    expect(clientIp(req('6.6.6.6') as never, false)).toBe('172.18.0.2');
  });

  it('trocar o primeiro IP a cada tentativa não escapa do bloqueio', async () => {
    const base = await start({}, { trustProxy: true });
    let last = 0;
    for (let i = 0; i < 11; i++) {
      const res = await fetch(`${base}/api/mail/verify`, {
        method: 'POST',
        headers: { ...JSON_H, 'x-access-code': 'errado', 'x-forwarded-for': `9.9.9.${i}, 200.10.20.30` },
        body: '{}',
      });
      last = res.status;
    }
    expect(last).toBe(429);
  });
});

describe('A02 · cabeçalhos e arquivos do site', () => {
  it('envia CSP rígida, COOP, CORP e Permissions-Policy em tudo', async () => {
    const base = await start();
    for (const url of [`${base}/`, `${base}/api/health`, `${base}/assets/app.js`]) {
      const res = await fetch(url);
      const csp = res.headers.get('content-security-policy') ?? '';
      expect(csp).toContain("script-src 'self'");
      expect(csp).not.toContain('unsafe-eval');
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toMatch(/img-src[^;]*http:/);
      expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin');
      expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('permissions-policy')).toContain('camera=()');
    }
  });

  it('não serve mapas de código (.map)', async () => {
    const base = await start();
    expect((await fetch(`${base}/assets/app.js.map`)).status).toBe(404);
  });

  it('não deixa sair da pasta do site por nenhuma variação de caminho', () => {
    for (const p of [
      '/../etc/passwd',
      '/..%2f..%2fetc%2fpasswd',
      '/%2e%2e/%2e%2e/etc/passwd',
      '/assets/..%5c..%5cpackage.json',
      '/assets/%00.js',
      '/%E0%A4%A',
    ]) {
      const r = resolveInside(site, p);
      expect(r === null || r.startsWith(site), p).toBe(true);
    }
  });
});

describe('A01 · SSRF (servidor acessando a rede interna em nome do usuário)', () => {
  it('bloqueia todas as formas de endereço interno, inclusive IPv4 dentro de IPv6', () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.1',
      '172.31.255.255',
      '192.168.0.10',
      '169.254.169.254',
      '100.100.100.200',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '198.18.0.1',
      '::1',
      '::',
      'fe80::1',
      'fd12:3456::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1', // forma que o new URL() gera — era aceita antes da 0.7.0
      '::ffff:a9fe:a9fe', // metadados da nuvem
      '0:0:0:0:0:ffff:7f00:1',
      '::7f00:1',
      '64:ff9b::a00:1', // NAT64 → 10.0.0.1
      '2002:c0a8:1::1', // 6to4 → 192.168.0.1
      '2001::1', // Teredo
      'nao-e-ip',
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of [
      '8.8.8.8',
      '200.147.67.142',
      '2804:14c::1',
      '2001:4860:4860::8888',
      '64:ff9b::808:808',
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(false);
    }
  });

  it('cliente das integrações recusa IP interno escrito de qualquer jeito na URL', async () => {
    const client = createHttpClient({ allowPrivateHosts: false, allowedHosts: [] });
    for (const url of [
      'https://2130706433/',
      'https://0x7f.1/',
      'https://127.1/',
      'https://017700000001/',
      'https://[::ffff:127.0.0.1]/',
      'https://[::ffff:a9fe:a9fe]/latest/meta-data/',
      'https://[64:ff9b::a9fe:a9fe]/',
      'https://169.254.169.254/latest/meta-data/',
      'https://[fd00::1]/',
    ]) {
      await expect(client(url), url).rejects.toMatchObject({ code: 'HOST_NOT_ALLOWED' });
    }
  });

  it('servidores de e-mail: nomes que resolvem para a rede interna são recusados', async () => {
    for (const host of ['localhost', '127.1', '2130706433', '0x7f000001', '169.254.169.254', '10.0.0.5']) {
      await expect(
        resolveEndpoint(mail, { host, port: 993, secure: true, user: 'u' }, 'imap'),
        host,
      ).rejects.toMatchObject({ code: expect.stringMatching(/HOST_NOT_ALLOWED|CONNECTION_FAILED/) });
    }
  });
});

describe('A05 · injeção em e-mails enviados', () => {
  const account = {
    email: 'contato@empresa.test',
    protocol: 'imap' as const,
    imap: { host: 'mail.empresa.test', port: 993, secure: true, user: 'contato@empresa.test' },
    smtp: { host: 'mail.empresa.test', port: 465, secure: true, user: 'contato@empresa.test' },
    password: 'x',
    allowInvalidCertificate: false,
  };

  it('quebra de linha no assunto ou no nome não cria cabeçalhos novos (Bcc escondido)', async () => {
    const built = await buildMessage(account, {
      fromName: 'Ana\r\nBcc: espiao@golpe.test',
      to: ['cliente@exemplo.test'],
      cc: [],
      bcc: [],
      subject: 'Proposta\r\nBcc: espiao@golpe.test\r\nX-Injetado: sim',
      text: 'Olá',
      attachments: [],
    });
    const head = built.raw.toString('utf8').split('\r\n\r\n')[0]!;
    expect(head).not.toMatch(/^Bcc:/im);
    expect(head).not.toMatch(/^X-Injetado:/im);
    expect(built.envelope.to).toEqual(['cliente@exemplo.test']);
  });

  it('anexos só entram como conteúdo; campos de caminho ou URL são ignorados', async () => {
    const built = await buildMessage(account, {
      to: ['cliente@exemplo.test'],
      cc: [],
      bcc: [],
      subject: 'Anexo',
      text: 'segue',
      attachments: [
        {
          filename: 'a.txt',
          contentBase64: Buffer.from('conteudo').toString('base64'),
          path: '/etc/passwd',
          href: 'http://169.254.169.254/',
        } as never,
      ],
    });
    const raw = built.raw.toString('utf8');
    expect(raw).toContain(Buffer.from('conteudo').toString('base64'));
    expect(raw).not.toContain('root:');
  });
});

describe('A10 · servidor de e-mail malicioso', () => {
  it('POP3 que manda dados sem fim derruba só a sessão, não o processo (teto de memória)', async () => {
    const { createServer: createTcp } = await import('node:net');
    const { Pop3Client, POP3_MAX_BUFFER_BYTES } = await import('../../mail/pop3.js');
    const chunk = Buffer.alloc(1024 * 1024, 0x61);
    const evil = createTcp((socket) => {
      socket.write('+OK pronto\r\n');
      socket.on('data', (d) => {
        const line = d.toString();
        if (/^RETR/i.test(line)) {
          socket.write('+OK lá vai\r\n');
          const pump = () => {
            while (socket.writable && socket.write(chunk));
          };
          socket.on('drain', pump);
          pump();
        } else socket.write('+OK\r\n');
      });
      socket.on('error', () => undefined);
    });
    await new Promise<void>((resolve) => evil.listen(0, '127.0.0.1', resolve));
    const port = (evil.address() as AddressInfo).port;
    try {
      const client = await Pop3Client.connect(
        { address: '127.0.0.1', servername: 'localhost', port, secure: false, user: 'u' },
        { requireTls: false, rejectUnauthorized: true },
      );
      await client.login('u', 'p');
      await expect(client.retr(1)).rejects.toThrow(/grande demais/);
      expect(POP3_MAX_BUFFER_BYTES).toBeLessThan(64 * 1024 * 1024);
      client.close();
    } finally {
      await new Promise<void>((resolve) => evil.close(() => resolve()));
    }
  }, 30_000);
});
