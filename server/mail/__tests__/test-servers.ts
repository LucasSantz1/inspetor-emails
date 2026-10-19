import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';
// @ts-expect-error — pacote de testes sem tipos
import hoodiecrow from 'hoodiecrow-imap';

export interface TestServers {
  imapPort: number;
  smtpPort: number;
  received: { from: string; to: string[]; raw: string }[];
  close(): Promise<void>;
}

const eml = (n: number, from: string, subject: string, body: string) =>
  [
    `From: ${from}`,
    'To: contato@imobiliaria.test',
    `Subject: ${subject}`,
    `Message-ID: <msg-${n}@test>`,
    `Date: Fri, 16 Oct 2026 0${n}:00:00 -0300`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
  ].join('\r\n');

/** Sobe um servidor IMAP (hoodiecrow) e um SMTP (smtp-server) locais para testes. */
export async function startTestServers(): Promise<TestServers> {
  const imap = hoodiecrow({
    plugins: ['IDLE', 'UIDPLUS', 'MOVE', 'SPECIAL-USE', 'LIST-STATUS', 'ENABLE', 'NAMESPACE'],
    storage: {
      INBOX: {
        messages: [
          { raw: eml(1, 'Ana <ana@loja.test>', 'Pedido entregue', 'Seu pedido chegou.'), flags: ['\\Seen'] },
          {
            raw: eml(
              2,
              'Comunicado | Bradesco <x@ciacontabil2.test>',
              'Recadastro TOKEN',
              'Atualize seus dados cadastrais.',
            ),
            flags: [],
          },
          { raw: eml(3, 'Zeca <z@ex.test>', 'Reunião', 'Amanhã às 10h.'), flags: [] },
        ],
      },
      '': {
        separator: '/',
        folders: {
          Sent: { 'special-use': '\\Sent' },
          Trash: { 'special-use': '\\Trash' },
        },
      },
    },
  });
  await new Promise<void>((resolve) => imap.listen(0, '127.0.0.1', resolve));
  const imapPort = (imap.server.address() as AddressInfo).port;

  const received: TestServers['received'] = [];
  const smtp = new SMTPServer({
    secure: false,
    disabledCommands: ['STARTTLS'],
    authOptional: false,
    onAuth(auth, _session, cb) {
      if (auth.username === 'testuser' && auth.password === 'testpass') cb(null, { user: auth.username });
      else cb(new Error('Invalid username or password'));
    },
    onData(stream, session, cb) {
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('end', () => {
        received.push({
          from: String(session.envelope.mailFrom && session.envelope.mailFrom.address),
          to: session.envelope.rcptTo.map((r) => r.address),
          raw: Buffer.concat(chunks).toString('utf8'),
        });
        cb();
      });
    },
  });
  smtp.on('error', () => undefined);
  await new Promise<void>((resolve) => smtp.listen(0, '127.0.0.1', resolve));
  const smtpPort = (smtp.server.address() as AddressInfo).port;

  return {
    imapPort,
    smtpPort,
    received,
    close: () =>
      Promise.all([
        new Promise<void>((r) => imap.close(() => r())),
        new Promise<void>((r) => smtp.close(() => r())),
      ]).then(() => undefined),
  };
}
