// @vitest-environment node
import { handleMailRequest } from '../../../server/mail/handlers';
import type { ServerConfig } from '../../../server/mail/config';
import { startTestServers, type TestServers } from '../../../server/mail/__tests__/test-servers';
import { startPop3TestServer } from '../../../server/mail/__tests__/pop3-test-server';
import type { MailAccountConnection } from '@/shared/mail-api';
import { IndexedDbFolderRepository } from '@/storage';
import { callMail, type Fetcher } from './api-client';
import { reconcileMailboxes, syncFolder } from './sync';

const config: ServerConfig = {
  accessCode: null,
  requireAccessCode: false,
  allowedHosts: [],
  allowPrivateHosts: true,
  crmAllowedHosts: [],
};

/** Liga o cliente direto no handler do servidor, sem HTTP. */
const fetcher: Fetcher = async (input, init) => {
  const op = String(input).split('/').pop()!;
  const r = await handleMailRequest(op, 'POST', JSON.parse(String(init?.body)), undefined, config);
  return new Response(JSON.stringify(r.body), {
    status: r.status,
    headers: { 'Content-Type': 'application/json' },
  });
};

let servers: TestServers;
let connection: MailAccountConnection;
const repo = new IndexedDbFolderRepository('sync-test');

beforeAll(async () => {
  servers = await startTestServers();
  connection = {
    email: 'contato@imobiliaria.test',
    imap: { host: 'localhost', port: servers.imapPort, secure: false, user: 'testuser' },
    smtp: { host: 'localhost', port: servers.smtpPort, secure: false, user: 'testuser' },
    password: 'testpass',
  };
});
afterAll(() => servers.close());

describe('sincronização de pastas', () => {
  it('espelha as pastas do servidor, sincroniza e mantém tudo coerente', async () => {
    const { mailboxes } = await callMail('mailboxes', { account: connection }, fetcher);
    const folders = await reconcileMailboxes('conta-1', mailboxes, repo);
    const inbox = folders.find((f) => f.source?.specialUse === 'inbox')!;
    expect(inbox.title).toBe('Caixa de entrada');
    expect(folders.map((f) => f.title)).toEqual(expect.arrayContaining(['Enviados', 'Lixeira']));

    // 1ª sincronização: baixa tudo
    const progress: string[] = [];
    const first = await syncFolder(inbox, connection, {
      repo,
      fetcher,
      onProgress: (p) => progress.push(p.phase),
    });
    expect(first).toMatchObject({ added: 3, removed: 0, notDownloaded: 0 });
    expect(progress).toContain('baixando');
    const stored = await repo.listMessages(inbox.id);
    expect(stored.map((m) => m.remote?.uid)).toHaveLength(3);
    expect(new TextDecoder().decode(stored[1]!.raw)).toContain('Recadastro TOKEN');

    // 2ª sincronização: nada muda
    const reloaded = (await repo.getFolder(inbox.id))!;
    expect(reloaded.source?.lastSyncAt).toBeTruthy();
    expect(await syncFolder(reloaded, connection, { repo, fetcher })).toMatchObject({
      added: 0,
      removed: 0,
      flagsChanged: 0,
    });

    // Mudanças feitas no servidor (outro computador / webmail) aparecem na próxima sincronização
    const [a, b] = stored.map((m) => m.remote!.uid);
    await callMail('action', { account: connection, mailbox: 'INBOX', uids: [a!], action: 'trash' }, fetcher);
    await callMail('action', { account: connection, mailbox: 'INBOX', uids: [b!], action: 'seen' }, fetcher);
    const third = await syncFolder(reloaded, connection, { repo, fetcher });
    expect(third).toMatchObject({ removed: 1, flagsChanged: 1 });
    const after = await repo.listMessages(inbox.id);
    expect(after).toHaveLength(2);
    expect(after.find((m) => m.remote!.uid === b)!.remote!.flags).toContain('\\Seen');
    expect((await repo.getFolder(inbox.id))!.messageCount).toBe(2);

    // Pasta criada no servidor passa a aparecer; reconciliar de novo não duplica
    const again = await reconcileMailboxes(
      'conta-1',
      (await callMail('mailboxes', { account: connection }, fetcher)).mailboxes,
      repo,
    );
    expect(again.filter((f) => f.source?.specialUse === 'inbox')).toHaveLength(1);
  });
});

describe('sincronização de conta POP3', () => {
  const msg = (n: number) =>
    [`From: c${n}@exemplo.test`, `Subject: Mensagem ${n}`, `Message-ID: <p${n}@t>`, '', `Corpo ${n}`].join(
      '\r\n',
    );

  it('baixa a entrada, mantém "lida" no navegador e acompanha o servidor', async () => {
    // Identificadores fora de ordem alfabética: a ordem de chegada é a da lista do servidor.
    const pop = await startPop3TestServer({
      messages: [
        { uidl: 'zzz', raw: msg(1) },
        { uidl: 'aaa', raw: msg(2) },
        { uidl: 'mmm', raw: msg(3) },
      ],
    });
    try {
      const account: MailAccountConnection = {
        ...connection,
        protocol: 'pop3',
        imap: { host: 'localhost', port: pop.port, secure: false, user: 'testuser' },
      };
      const popRepo = new IndexedDbFolderRepository('sync-pop3-test');
      const { mailboxes } = await callMail('mailboxes', { account }, fetcher);
      const [inbox] = await reconcileMailboxes('conta-pop', mailboxes, popRepo);
      expect(inbox!.title).toBe('Caixa de entrada');

      expect(await syncFolder(inbox!, account, { repo: popRepo, fetcher })).toMatchObject({ added: 3 });
      const stored = await popRepo.listMessages(inbox!.id);
      const uidOf = (n: number) =>
        stored.find((m) => new TextDecoder().decode(m.raw).includes(`Mensagem ${n}`))!.remote!.uid;

      // "Lida" marcada no navegador não é desfeita pela próxima sincronização.
      await popRepo.updateRemoteFlags(inbox!.id, new Map([[uidOf(1), ['\\Seen']]]));
      // Chega uma nova e outra é apagada por outro programa.
      pop.messages.push({ uidl: 'bbb', raw: msg(4) });
      pop.messages.splice(1, 1);

      const reloaded = (await popRepo.getFolder(inbox!.id))!;
      expect(await syncFolder(reloaded, account, { repo: popRepo, fetcher })).toMatchObject({
        added: 1,
        removed: 1,
        flagsChanged: 0,
      });
      const after = await popRepo.listMessages(inbox!.id);
      expect(after).toHaveLength(3);
      expect(after.find((m) => m.remote!.uid === uidOf(1))!.remote!.flags).toContain('\\Seen');
      expect((await popRepo.getFolder(inbox!.id))!.source?.serverUnseen).toBeNull();
    } finally {
      await pop.close();
    }
  });
});
