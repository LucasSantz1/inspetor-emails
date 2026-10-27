// @vitest-environment node
/**
 * PLT-09: e-mail novo aparece na hora. Vigia por IMAP IDLE (servidor de teste hoodiecrow) e canal
 * de eventos (SSE) com sessão, cargo e reconexão.
 */
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ImapFlow } from 'imapflow';
import type { MailAccountConnection } from '../../../src/shared/mail-api.js';
import type { ServerConfig } from '../config.js';
import { createMailWatcher, WatchLimitError, type IdleClient, type WatchEvent } from '../watch.js';
import { startTestServers, type TestServers } from './test-servers.js';
import { testDb } from '../../auth/__tests__/pglite.js';
import { createAuthService, type AuthService } from '../../auth/service.js';
import { createMailAccounts } from '../../auth/mail-accounts.js';
import { createRequestHandler } from '../../http/app.js';
import type { Db } from '../../db/db.js';

const config: ServerConfig = {
  accessCode: 'codigo-da-instalacao-123',
  requireAccessCode: true,
  allowedHosts: [],
  allowPrivateHosts: true,
  crmAllowedHosts: [],
};

let servers: TestServers;
beforeAll(async () => {
  servers = await startTestServers();
});
afterAll(() => servers.close());

const account = (): MailAccountConnection => ({
  email: 'contato@imobiliaria.test',
  protocol: 'imap',
  imap: { host: 'localhost', port: servers.imapPort, secure: false, user: 'testuser' },
  smtp: { host: 'localhost', port: servers.smtpPort, secure: false, user: 'testuser' },
  password: 'testpass',
  allowInvalidCertificate: false,
});

/** Entrega um e-mail novo na Caixa de Entrada por outra conexão (como um remetente faria). */
async function deliver(subject: string) {
  const c = new ImapFlow({
    host: '127.0.0.1',
    port: servers.imapPort,
    secure: false,
    doSTARTTLS: false,
    auth: { user: 'testuser', pass: 'testpass' },
    logger: false,
  });
  await c.connect();
  await c.append('INBOX', `From: a@b.test\r\nSubject: ${subject}\r\n\r\nolá`);
  await c.logout();
}

const until = async (check: () => boolean, ms = 5_000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('tempo esgotado');
    await new Promise((r) => setTimeout(r, 25));
  }
};

describe('vigia da Caixa de Entrada (IMAP IDLE)', () => {
  it('avisa "ouvindo" e, quando chega e-mail, "novo" — sem assunto nem remetente', async () => {
    const watcher = createMailWatcher(config, { lingerMs: 0 });
    const events: WatchEvent[] = [];
    const stop = watcher.subscribe(
      'u1',
      'c1',
      async () => account(),
      (e) => events.push(e),
    );
    await until(() => events.some((e) => e.tipo === 'estado' && e.estado === 'ouvindo'));
    await deliver('Proposta do apartamento');
    await until(() => events.some((e) => e.tipo === 'novo'));
    const novo = events.find((e) => e.tipo === 'novo')!;
    expect(novo).toMatchObject({ tipo: 'novo', conta: 'c1', pasta: 'INBOX' });
    expect(JSON.stringify(events)).not.toContain('Proposta');
    stop();
    watcher.close();
  });

  it('abas da mesma pessoa dividem uma conexão; a última a sair encerra', async () => {
    const opened: FakeClient[] = [];
    const watcher = createMailWatcher(config, {
      open: async () => {
        const c = new FakeClient();
        opened.push(c);
        return c;
      },
      lingerMs: 0,
    });
    const a = watcher.subscribe(
      'u1',
      'c1',
      async () => account(),
      () => {},
    );
    const b = watcher.subscribe(
      'u1',
      'c1',
      async () => account(),
      () => {},
    );
    await until(() => opened.length === 1 && opened[0]!.idling);
    expect(watcher.size).toBe(1);
    a();
    expect(watcher.size).toBe(1);
    b();
    await until(() => watcher.size === 0);
    expect(opened[0]!.loggedOut).toBe(true);
  });

  it('caiu: reconecta com espera crescente e avisa a tela', async () => {
    const opened: FakeClient[] = [];
    let fail = 2;
    const watcher = createMailWatcher(config, {
      open: async () => {
        if (fail-- > 0) throw new Error('servidor fora do ar');
        const c = new FakeClient();
        opened.push(c);
        return c;
      },
      backoff: { min: 10, max: 40 },
    });
    const events: WatchEvent[] = [];
    watcher.subscribe(
      'u1',
      'c1',
      async () => account(),
      (e) => events.push(e),
    );
    await until(() => opened.length === 1 && opened[0]!.idling);
    expect(events.filter((e) => e.tipo === 'estado').map((e) => (e as { estado: string }).estado)).toEqual([
      'reconectando',
      'reconectando',
      'ouvindo',
    ]);
    // A conexão cai no meio: volta sozinha.
    opened[0]!.emit('close');
    await until(() => opened.length === 2 && opened[1]!.idling);
    opened[1]!.emit('exists', { path: 'INBOX', count: 5, prevCount: 4 });
    expect(events.at(-1)).toMatchObject({ tipo: 'novo', total: 5 });
    watcher.close();
  });

  it('conta removida para a vigia; limite de caixas por pessoa', async () => {
    const watcher = createMailWatcher(config, { open: async () => new FakeClient(), maxPerUser: 2 });
    const events: WatchEvent[] = [];
    watcher.subscribe(
      'u1',
      'sumiu',
      async () => {
        throw new Error('Conta de e-mail não encontrada.');
      },
      (e) => events.push(e),
    );
    await until(() => events.some((e) => e.tipo === 'estado' && e.estado === 'parado'));
    expect(watcher.size).toBe(0);
    watcher.subscribe(
      'u1',
      'a',
      async () => account(),
      () => {},
    );
    watcher.subscribe(
      'u1',
      'b',
      async () => account(),
      () => {},
    );
    expect(() =>
      watcher.subscribe(
        'u1',
        'c',
        async () => account(),
        () => {},
      ),
    ).toThrow(WatchLimitError);
    watcher.subscribe(
      'u2',
      'c',
      async () => account(),
      () => {},
    ); // outra pessoa tem a própria cota
    watcher.close();
  });
});

describe('canal de eventos /api/eventos (SSE)', () => {
  let db: Db;
  let auth: AuthService;
  let server: Server;
  let base: string;

  beforeAll(async () => {
    ({ db } = await testDb());
    const key = randomBytes(32);
    auth = createAuthService(db, { masterKey: key, passwordParams: { N: 1024, r: 8, p: 1, keylen: 64 } });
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
      mail: config,
      serveSite: false,
      auth,
      watcher: createMailWatcher(config, { lingerMs: 0 }),
    });
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await db.close();
  });

  /** Lê o fluxo SSE e junta os eventos (nome + dados). */
  async function listen(token: string, signal: AbortSignal) {
    const r = await fetch(`${base}/api/eventos`, {
      headers: { cookie: `__Host-inspetor_sessao=${token}` },
      signal,
    });
    const events: { event: string; data: Record<string, unknown> }[] = [];
    const reader = r.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, i);
            buffer = buffer.slice(i + 2);
            const event = /^event: (.+)$/m.exec(block)?.[1];
            const data = /^data: (.+)$/m.exec(block)?.[1];
            if (event && data) events.push({ event, data: JSON.parse(data) as Record<string, unknown> });
          }
        }
      } catch {
        /* abortado */
      }
    })();
    return { status: r.status, type: r.headers.get('content-type'), events };
  }

  it('com sessão: vigia as contas da pessoa e avisa quando chega e-mail', async () => {
    const { token } = await auth.setup(
      { empresa: 'Exemplo', nome: 'Paula Admin', usuario: 'paula', senha: 'cavalo azul bateria grampo' },
      '203.0.113.9',
    );
    const user = (await auth.session(token))!;
    const { id } = await createMailAccounts(auth).save(
      user,
      {
        rotulo: 'Contato',
        email: 'contato@imobiliaria.test',
        imap: account().imap,
        smtp: account().smtp,
        password: 'testpass',
      },
      '203.0.113.9',
    );
    const abort = new AbortController();
    const s = await listen(token, abort.signal);
    expect(s.status).toBe(200);
    expect(s.type).toContain('text/event-stream');
    await until(() => s.events.some((e) => e.event === 'pronto'));
    expect(s.events.find((e) => e.event === 'pronto')!.data).toEqual({ contas: [id], caixas: [] });
    await until(() => s.events.some((e) => e.event === 'estado' && e.data.estado === 'ouvindo'));
    await deliver('Visita amanhã');
    await until(() => s.events.some((e) => e.event === 'novo'));
    expect(s.events.find((e) => e.event === 'novo')!.data).toMatchObject({ conta: id, pasta: 'INBOX' });
    abort.abort();
  });

  it('sem sessão: 401; pedido marcado como de outro site: 403', async () => {
    expect((await fetch(`${base}/api/eventos`)).status).toBe(401);
    const r = await fetch(`${base}/api/eventos`, { headers: { 'sec-fetch-site': 'cross-site' } });
    expect(r.status).toBe(403);
  });
});

/** Cliente IMAP de mentira: conecta, "entra em IDLE" e deixa o teste disparar eventos. */
class FakeClient extends EventEmitter implements IdleClient {
  idling = false;
  loggedOut = false;
  async connect() {}
  async mailboxOpen() {
    return { exists: 4 };
  }
  async idle() {
    this.idling = true;
  }
  async logout() {
    this.loggedOut = true;
    this.emit('close');
  }
  close() {
    this.emit('close');
  }
}
