// @vitest-environment node
/**
 * Pastas no servidor, como no Thunderbird: Spam e Arquivo sempre presentes; criar, criar dentro de
 * outra, renomear e apagar (as mensagens vão para a Lixeira); arquivar uma mensagem.
 */
import { ImapFlow } from 'imapflow';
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

type Box = { path: string; specialUse: string | null; total: number | null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- respostas variam por operação
const call = async <T = any>(op: string, body: Record<string, unknown>) => {
  const r = await handleMailRequest(op, 'POST', { account, ...body }, 'segredo', config);
  return r as { status: number; body: { ok: boolean; data: T; error: { code: string; message: string } } };
};
const folder = (f: Record<string, unknown>) =>
  call<{ path: string | null; mailboxes: Box[] }>('folder', { folder: f });

beforeEach(async () => {
  servers = await startTestServers();
  account = {
    email: 'contato@imobiliaria.test',
    protocol: 'imap',
    imap: { host: 'localhost', port: servers.imapPort, secure: false, user: 'testuser' },
    smtp: { host: 'localhost', port: servers.smtpPort, secure: false, user: 'testuser' },
    password: 'testpass',
    allowInvalidCertificate: false,
  };
});
afterEach(() => servers.close());

describe('pastas no servidor', () => {
  it('toda conta IMAP passa a ter Spam e Arquivo, sem duplicar', async () => {
    const first = (await call<{ mailboxes: Box[] }>('mailboxes', {})).body.data.mailboxes;
    expect(first.find((b) => b.specialUse === 'junk')?.path).toBe('Junk');
    expect(first.find((b) => b.specialUse === 'archive')?.path).toBe('Archive');
    const again = (await call<{ mailboxes: Box[] }>('mailboxes', {})).body.data.mailboxes;
    expect(again.filter((b) => b.specialUse === 'junk')).toHaveLength(1);
    expect(again.filter((b) => b.specialUse === 'archive')).toHaveLength(1);
  });

  it('cria, cria dentro de outra, renomeia e apaga', async () => {
    const created = await folder({ do: 'create', name: 'Clientes' });
    expect(created.body).toMatchObject({ ok: true, data: { path: 'Clientes' } });
    expect(created.body.data.mailboxes.some((b) => b.path === 'Clientes')).toBe(true);

    const sub = await folder({ do: 'create', name: 'Ana Souza', parent: 'Clientes' });
    expect(sub.body.data.path).toBe('Clientes/Ana Souza');

    const dup = await folder({ do: 'create', name: 'clientes' });
    expect(dup.body).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });

    const renamed = await folder({ do: 'rename', path: 'Clientes/Ana Souza', name: 'Ana e Bruno' });
    expect(renamed.body.data.path).toBe('Clientes/Ana e Bruno');
    expect(renamed.body.data.mailboxes.some((b) => b.path === 'Clientes/Ana Souza')).toBe(false);

    // Com subpasta não apaga; sem, apaga.
    expect((await folder({ do: 'delete', path: 'Clientes' })).body.error.message).toContain('subpastas');
    expect((await folder({ do: 'delete', path: 'Clientes/Ana e Bruno' })).body.ok).toBe(true);
    const gone = await folder({ do: 'delete', path: 'Clientes' });
    expect(gone.body.data.mailboxes.some((b) => b.path.startsWith('Clientes'))).toBe(false);
  });

  it('apagar uma pasta com mensagens manda as mensagens para a Lixeira', async () => {
    await folder({ do: 'create', name: 'Propostas' });
    const moved = await call('action', {
      mailbox: 'INBOX',
      uids: [1, 2],
      action: 'move',
      destination: 'Propostas',
    });
    expect(moved.body.ok).toBe(true);
    const before = (await call<{ mailboxes: Box[] }>('mailboxes', {})).body.data.mailboxes;
    const trashBefore = before.find((b) => b.specialUse === 'trash')!.total ?? 0;
    const r = await folder({ do: 'delete', path: 'Propostas' });
    expect(r.body.ok).toBe(true);
    expect(r.body.data.mailboxes.find((b) => b.specialUse === 'trash')!.total).toBe(trashBefore + 2);
  });

  it('pastas do sistema não são renomeadas nem apagadas; nomes inválidos são recusados', async () => {
    await call('mailboxes', {});
    for (const path of ['INBOX', 'Sent', 'Trash', 'Junk', 'Archive']) {
      const r = await folder({ do: 'delete', path });
      expect(r.body.error.message).toContain('pastas do sistema');
    }
    expect((await folder({ do: 'rename', path: 'INBOX', name: 'Outra' })).body.ok).toBe(false);
    for (const name of ['a/b', 'a.b', '*', 'INBOX', '', 'x'.repeat(101)])
      expect((await folder({ do: 'create', name })).status).toBe(400);
    expect((await folder({ do: 'create', name: 'X', parent: 'Nao/Existe' })).body.error.code).toBe(
      'MAILBOX_NOT_FOUND',
    );
  });

  it('acentos funcionam (UTF-7 modificado no servidor)', async () => {
    const r = await folder({ do: 'create', name: 'Negociações em andamento' });
    expect(r.body.data.mailboxes.some((b) => b.path === 'Negociações em andamento')).toBe(true);
  });

  it('arquivar move a mensagem para o Arquivo', async () => {
    const r = await call('action', { mailbox: 'INBOX', uids: [3], action: 'archive' });
    expect(r.body).toMatchObject({ ok: true, data: { done: 1, movedTo: 'Archive' } });
    const c = new ImapFlow({
      host: '127.0.0.1',
      port: servers.imapPort,
      secure: false,
      doSTARTTLS: false,
      auth: { user: 'testuser', pass: 'testpass' },
      logger: false,
    });
    await c.connect();
    const status = await c.status('Archive', { messages: true });
    await c.logout();
    expect(status && status.messages).toBe(1);
  });

  it('POP3 não tem pastas no servidor', async () => {
    const r = await handleMailRequest(
      'folder',
      'POST',
      { account: { ...account, protocol: 'pop3' }, folder: { do: 'create', name: 'X' } },
      'segredo',
      config,
    );
    expect(r.body).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
  });
});
