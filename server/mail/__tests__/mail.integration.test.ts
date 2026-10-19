// @vitest-environment node
import type { MailAccountConnection } from '../../../src/shared/mail-api.js';
import type { ServerConfig } from '../config.js';
import { handleMailRequest } from '../handlers.js';
import { startTestServers, type TestServers } from './test-servers.js';

const config: ServerConfig = {
  accessCode: 'segredo',
  requireAccessCode: true,
  allowedHosts: [],
  allowPrivateHosts: true,
  crmAllowedHosts: [],
};
let servers: TestServers;
let account: MailAccountConnection;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- respostas variam por operação; os testes conferem os campos
const call = async <T = any>(op: string, body: Record<string, unknown>, code = 'segredo') => {
  const r = await handleMailRequest(op, 'POST', { account, ...body }, code, config);
  return r as { status: number; body: { ok: boolean; data: T; error: { code: string; message: string } } };
};

beforeAll(async () => {
  servers = await startTestServers();
  account = {
    email: 'contato@imobiliaria.test',
    imap: { host: 'localhost', port: servers.imapPort, secure: false, user: 'testuser' },
    smtp: { host: 'localhost', port: servers.smtpPort, secure: false, user: 'testuser' },
    password: 'testpass',
  };
});
afterAll(() => servers.close());

describe('API de e-mail (contra servidores IMAP/SMTP de teste)', () => {
  it('recusa sem código de acesso', async () => {
    const r = await call('mailboxes', {}, 'errado');
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('ACCESS_DENIED');
  });

  it('valida os dados da requisição', async () => {
    const r = await handleMailRequest('sync', 'POST', { account }, 'segredo', config);
    expect(r.status).toBe(400);
    expect(r.body.ok).toBe(false);
  });

  it('informa senha errada de forma clara', async () => {
    const r = await handleMailRequest(
      'mailboxes',
      'POST',
      { account: { ...account, password: 'x' } },
      'segredo',
      config,
    );
    expect(r.body).toMatchObject({ ok: false, error: { code: 'AUTH_FAILED' } });
  });

  it('verifica a conta (IMAP + SMTP) e lista as pastas com tipo especial', async () => {
    const r = await call('verify', {});
    expect(r.body.ok).toBe(true);
    const boxes = r.body.data.mailboxes as { path: string; specialUse: string | null; total: number }[];
    expect(boxes.find((b) => b.path === 'INBOX')).toMatchObject({ specialUse: 'inbox', total: 3 });
    expect(boxes.find((b) => b.path === 'Sent')?.specialUse).toBe('sent');
    expect(boxes.find((b) => b.path === 'Trash')?.specialUse).toBe('trash');
  });

  it('sincroniza metadados e baixa mensagens completas', async () => {
    const sync = await call('sync', { mailbox: 'INBOX' });
    expect(sync.body.data.total).toBe(3);
    const uids = sync.body.data.messages.map((m: { uid: number }) => m.uid);
    expect(sync.body.data.messages[0].flags).toContain('\\Seen');

    const fetched = await call('fetch', { mailbox: 'INBOX', uids });
    expect(fetched.body.data.remaining).toEqual([]);
    const raw = Buffer.from(fetched.body.data.messages[1].sourceBase64, 'base64').toString('utf8');
    expect(raw).toContain('Subject: Recadastro TOKEN');
  });

  it('marca como lida e move para Spam (criando a pasta) e Lixeira', async () => {
    const { body } = await call('sync', { mailbox: 'INBOX' });
    const [first, second, third] = body.data.messages.map((m: { uid: number }) => m.uid);

    expect((await call('action', { mailbox: 'INBOX', uids: [third], action: 'seen' })).body.ok).toBe(true);
    const junk = await call('action', { mailbox: 'INBOX', uids: [second], action: 'junk' });
    expect(junk.body.data).toMatchObject({ done: 1, movedTo: 'Junk' });
    const trash = await call('action', { mailbox: 'INBOX', uids: [first], action: 'trash' });
    expect(trash.body.data.movedTo).toBe('Trash');

    const after = await call('sync', { mailbox: 'INBOX' });
    expect(after.body.data.total).toBe(1);
    expect(after.body.data.messages[0].flags).toContain('\\Seen');
    expect((await call('sync', { mailbox: 'Junk' })).body.data.total).toBe(1);
  });

  it('envia e-mail com anexo e salva em Enviados', async () => {
    const r = await call('send', {
      message: {
        fromName: 'Imobiliária Teste',
        to: ['cliente@ex.test'],
        bcc: ['oculto@ex.test'],
        subject: 'Re: Proposta',
        text: 'Olá! Segue a proposta.',
        inReplyTo: '<msg-1@test>',
        references: ['<msg-1@test>'],
        attachments: [
          {
            filename: 'proposta.txt',
            contentType: 'text/plain',
            contentBase64: Buffer.from('conteúdo').toString('base64'),
          },
        ],
      },
    });
    expect(r.body.ok).toBe(true);
    expect(r.body.data.savedTo).toBe('Sent');
    const msg = servers.received.at(-1)!;
    expect(msg.to.sort()).toEqual(['cliente@ex.test', 'oculto@ex.test']);
    expect(msg.raw).toContain('In-Reply-To: <msg-1@test>');
    expect(msg.raw).not.toMatch(/^Bcc:/im);
    expect(msg.raw).toContain('proposta.txt');
    expect((await call('sync', { mailbox: 'Sent' })).body.data.total).toBe(1);
  });

  it('pasta inexistente retorna erro próprio', async () => {
    const r = await call('sync', { mailbox: 'NaoExiste' });
    expect(r.body.error.code).toBe('MAILBOX_NOT_FOUND');
  });
});
