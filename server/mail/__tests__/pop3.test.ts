// @vitest-environment node
import type { MailAccountConnection } from '../../../src/shared/mail-api.js';
import type { ServerConfig } from '../config.js';
import { MailError } from '../errors.js';
import { resolveEndpoint } from '../guard.js';
import { handleMailRequest } from '../handlers.js';
import { Pop3Client, pop3Uid, unstuffDots, withPop3 } from '../pop3.js';
import { startPop3TestServer, type Pop3TestServer } from './pop3-test-server.js';
import { startTestServers, type TestServers } from './test-servers.js';

const config: ServerConfig = {
  accessCode: 'segredo',
  requireAccessCode: true,
  allowedHosts: [],
  allowPrivateHosts: true,
  crmAllowedHosts: [],
};

const eml = (n: number, subject: string, body: string) =>
  [
    'From: Cliente <cliente@exemplo.test>',
    'To: contato@imobiliaria.test',
    `Subject: ${subject}`,
    `Message-ID: <pop-${n}@test>`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
  ].join('\r\n');

const sample = () => [
  { uidl: 'uid-aaa', raw: eml(1, 'Visita ao apartamento', 'Podemos marcar sábado?') },
  { uidl: 'uid-bbb', raw: eml(2, 'Linhas com ponto', '.começa com ponto\r\n.\r\n..dois pontos\r\nfim') },
  { uidl: 'uid-ccc', raw: eml(3, 'Atualize seu cadastro', 'Clique para não perder o acesso.') },
];

const endpoint = (port: number, secure: boolean) => ({
  address: '127.0.0.1',
  servername: 'localhost',
  port,
  secure,
  user: 'testuser',
});

describe('POP3 · funções puras', () => {
  it('remove o ponto de escape só no início das linhas', () => {
    const body = Buffer.from('..primeira\r\nmeio..ponto\r\n..\r\n...três\r\n');
    expect(unstuffDots(body).toString()).toBe('.primeira\r\nmeio..ponto\r\n.\r\n..três\r\n');
    expect(unstuffDots(Buffer.from('sem ponto\r\n')).toString()).toBe('sem ponto\r\n');
  });

  it('gera um identificador numérico estável, positivo e seguro no JavaScript', () => {
    const a = pop3Uid('000012ab4f5e');
    expect(a).toBe(pop3Uid('000012ab4f5e'));
    expect(a).not.toBe(pop3Uid('000012ab4f5f'));
    expect(Number.isSafeInteger(a) && a > 0).toBe(true);
  });

  it('só aceita as portas de POP3 fora do modo de testes', async () => {
    const strict = { ...config, allowPrivateHosts: false };
    await expect(
      resolveEndpoint(strict, { host: 'mail.exemplo.com.br', port: 993, secure: true, user: 'u' }, 'pop3'),
    ).rejects.toThrow(/Porta 993 não é permitida para POP3/);
  });
});

describe('POP3 · API de e-mail (contra um servidor POP3 de teste)', () => {
  let pop: Pop3TestServer;
  let smtp: TestServers;
  let account: MailAccountConnection;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- respostas variam por operação
  const call = async <T = any>(op: string, body: Record<string, unknown> = {}, acc = account) => {
    const r = await handleMailRequest(op, 'POST', { account: acc, ...body }, 'segredo', config);
    return r as { status: number; body: { ok: boolean; data: T; error: { code: string; message: string } } };
  };

  beforeAll(async () => {
    smtp = await startTestServers();
  });
  afterAll(() => smtp.close());

  beforeEach(async () => {
    pop = await startPop3TestServer({ messages: sample() });
    account = {
      email: 'contato@imobiliaria.test',
      protocol: 'pop3',
      imap: { host: 'localhost', port: pop.port, secure: false, user: 'testuser' },
      smtp: { host: 'localhost', port: smtp.smtpPort, secure: false, user: 'testuser' },
      password: 'testpass',
    };
  });
  afterEach(() => pop.close());

  it('conecta e mostra só a caixa de entrada', async () => {
    const r = await call('verify');
    expect(r.status).toBe(200);
    expect(r.body.data.mailboxes).toEqual([
      expect.objectContaining({ path: 'INBOX', specialUse: 'inbox', total: 3 }),
    ]);
    expect(pop.commands).toContain('PASS ***');
    expect(pop.commands.at(-1)).toBe('QUIT');
  });

  it('lista as mensagens na ordem de chegada, sem marcadores', async () => {
    const r = await call('sync', { mailbox: 'INBOX' });
    expect(r.body.data).toMatchObject({ uidValidity: 'pop3', total: 3, truncated: false, protocol: 'pop3' });
    const uids = r.body.data.messages.map((m: { uid: number }) => m.uid);
    expect(uids).toEqual(['uid-aaa', 'uid-bbb', 'uid-ccc'].map(pop3Uid));
    expect(r.body.data.messages.every((m: { flags: string[] }) => m.flags.length === 0)).toBe(true);
  });

  it('baixa a mensagem original, desfazendo o escape de pontos', async () => {
    const uid = pop3Uid('uid-bbb');
    const r = await call('fetch', { mailbox: 'INBOX', uids: [uid] });
    expect(r.status).toBe(200);
    const raw = Buffer.from(r.body.data.messages[0].sourceBase64, 'base64').toString('utf8');
    expect(raw).toBe(sample()[1]!.raw + '\r\n');
    expect(r.body.data.remaining).toEqual([]);
  });

  it('ignora identificadores que já não existem no servidor', async () => {
    const r = await call('fetch', { mailbox: 'INBOX', uids: [12345] });
    expect(r.body.data).toEqual({ messages: [], remaining: [] });
  });

  it('exclui do servidor só quando a sessão termina bem', async () => {
    const r = await call('action', { mailbox: 'INBOX', uids: [pop3Uid('uid-ccc')], action: 'delete' });
    expect(r.body.data).toEqual({ done: 1, movedTo: null });
    expect(pop.messages.map((m) => m.uidl)).toEqual(['uid-aaa', 'uid-bbb']);

    await expect(
      withPop3(config, account, async (c) => {
        await c.dele(1);
        throw new Error('falha no meio');
      }),
    ).rejects.toThrow();
    expect(pop.messages).toHaveLength(2);
  });

  it('recusa Spam, Lixeira e "lida" sem nem conectar', async () => {
    const before = pop.commands.length;
    for (const action of ['junk', 'trash', 'seen']) {
      const r = await call('action', { mailbox: 'INBOX', uids: [1], action });
      expect(r.status).toBe(400);
    }
    expect(pop.commands.length).toBe(before);
  });

  it('não procura outras pastas', async () => {
    const r = await call('sync', { mailbox: 'INBOX/Spam' });
    expect(r.status).toBe(404);
  });

  it('avisa senha errada sem repetir o que o servidor respondeu', async () => {
    const r = await call('verify', {}, { ...account, password: 'errada' });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('AUTH_FAILED');
    expect(r.body.error.message).toContain('POP3');
    expect(r.body.error.message).not.toContain('testuser');
  });

  it('envia pelo SMTP e não tenta salvar em "Enviados"', async () => {
    const r = await call('send', { message: { to: ['cliente@exemplo.test'], subject: 'Oi', text: 'Teste' } });
    expect(r.status).toBe(200);
    expect(r.body.data.savedTo).toBeNull();
  });
});

describe('POP3 · segurança da conexão', () => {
  it('funciona com TLS direto (porta 995)', async () => {
    const pop = await startPop3TestServer({ messages: sample(), mode: 'tls' });
    try {
      const c = await Pop3Client.connect(endpoint(pop.port, true), {
        requireTls: true,
        rejectUnauthorized: false,
      });
      await c.login('testuser', 'testpass');
      expect(await c.stat()).toMatchObject({ count: 3 });
      await c.quit();
    } finally {
      await pop.close();
    }
  });

  it('recusa certificado inválido quando não foi autorizado', async () => {
    const pop = await startPop3TestServer({ messages: sample(), mode: 'tls' });
    try {
      await expect(
        Pop3Client.connect(endpoint(pop.port, true), { requireTls: true, rejectUnauthorized: true }),
      ).rejects.toThrow();
    } finally {
      await pop.close();
    }
  });

  it('ativa o TLS com STLS antes de mandar a senha', async () => {
    const pop = await startPop3TestServer({ messages: sample(), mode: 'stls' });
    try {
      const c = await Pop3Client.connect(endpoint(pop.port, false), {
        requireTls: true,
        rejectUnauthorized: false,
      });
      await c.login('testuser', 'testpass');
      expect((await c.uidl()).size).toBe(3);
      await c.quit();
      expect(pop.commands.indexOf('STLS')).toBeLessThan(pop.commands.indexOf('PASS ***'));
    } finally {
      await pop.close();
    }
  });

  it('não manda a senha se o servidor não aceitar STLS', async () => {
    const pop = await startPop3TestServer({ messages: sample(), mode: 'plain' });
    try {
      const error = await Pop3Client.connect(endpoint(pop.port, false), {
        requireTls: true,
        rejectUnauthorized: true,
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(MailError);
      expect((error as MailError).code).toBe('TLS_FAILED');
      expect(pop.commands).not.toContain('PASS ***');
    } finally {
      await pop.close();
    }
  });

  it('explica quando o servidor não tem UIDL', async () => {
    const pop = await startPop3TestServer({ messages: sample(), supportsUidl: false });
    try {
      const r = await handleMailRequest(
        'sync',
        'POST',
        {
          mailbox: 'INBOX',
          account: {
            email: 'contato@imobiliaria.test',
            protocol: 'pop3',
            imap: { host: 'localhost', port: pop.port, secure: false, user: 'testuser' },
            smtp: { host: 'localhost', port: 25, secure: false, user: 'testuser' },
            password: 'testpass',
          },
        },
        'segredo',
        config,
      );
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.body)).toContain('UIDL');
    } finally {
      await pop.close();
    }
  });
});
