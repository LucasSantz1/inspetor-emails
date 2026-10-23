import { isIP } from 'node:net';
import { ImapFlow, type ListResponse } from 'imapflow';
import {
  MAIL_LIMITS,
  type FetchedMessage,
  type MailAccountConnection,
  type MailAction,
  type MailboxInfo,
  type MailResponses,
  type RemoteMessageMeta,
  type SpecialUse,
} from '../../src/shared/mail-api.js';
import type { ServerConfig } from './config.js';
import { MailError, toMailError } from './errors.js';
import { resolveEndpoint } from './guard.js';
import { trimLargeMessage } from './trim.js';

const CONNECTION_TIMEOUT_MS = 12_000;
const SOCKET_TIMEOUT_MS = 40_000;

/** Abre uma conexão IMAP, executa `fn` e sempre encerra a conexão. */
export async function withImap<T>(
  config: ServerConfig,
  account: MailAccountConnection,
  fn: (client: ImapFlow) => Promise<T>,
): Promise<T> {
  const ep = await resolveEndpoint(config, account.imap, 'imap');
  const client = new ImapFlow({
    host: ep.address,
    port: ep.port,
    secure: ep.secure,
    servername: isIP(ep.servername) ? undefined : ep.servername,
    // Sem TLS direto, exige STARTTLS — a senha nunca trafega aberta (exceto em dev local).
    doSTARTTLS: ep.secure ? undefined : !config.allowPrivateHosts,
    auth: { user: ep.user, pass: account.password },
    tls: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: !account.allowInvalidCertificate,
      servername: isIP(ep.servername) ? undefined : ep.servername,
    },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: CONNECTION_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
    clientInfo: { name: 'Inspetor de E-mails' },
  });
  // Erros assíncronos do socket não podem derrubar a função.
  client.on('error', () => undefined);
  try {
    await client.connect();
  } catch (e) {
    client.close();
    throw toMailError(e, 'imap');
  }
  try {
    return await fn(client);
  } catch (e) {
    throw toMailError(e, 'imap');
  } finally {
    await client.logout().catch(() => client.close());
  }
}

const SPECIAL_USE: Record<string, SpecialUse> = {
  '\\Inbox': 'inbox',
  '\\Junk': 'junk',
  '\\Trash': 'trash',
  '\\Sent': 'sent',
  '\\Drafts': 'drafts',
  '\\Archive': 'archive',
  '\\All': 'all',
  '\\Flagged': 'flagged',
};

/** Nomes comuns quando o servidor não informa SPECIAL-USE (ex.: cPanel/Dovecot, Outlook, Gmail em pt-BR). */
const NAME_HINTS: [RegExp, SpecialUse][] = [
  [/^inbox$/i, 'inbox'],
  [/(^|[./])(junk|spam|lixo eletr[oô]nico|junk e-?mail)$/i, 'junk'],
  [/(^|[./])(trash|lixeira|deleted( items| messages)?|itens exclu[ií]dos)$/i, 'trash'],
  [/(^|[./])(sent|enviados?|itens enviados|sent( items| messages| mail)?)$/i, 'sent'],
  [/(^|[./])(drafts?|rascunhos?)$/i, 'drafts'],
  [/(^|[./])(archive|arquivo|arquivados?)$/i, 'archive'],
];

function specialUseOf(m: ListResponse): SpecialUse {
  if (m.specialUse && SPECIAL_USE[m.specialUse]) return SPECIAL_USE[m.specialUse]!;
  return NAME_HINTS.find(([re]) => re.test(m.path))?.[1] ?? null;
}

async function listRaw(client: ImapFlow): Promise<MailboxInfo[]> {
  const list = await client.list({ statusQuery: { messages: true, unseen: true } });
  return list
    .filter((m) => !m.flags.has('\\Noselect') && !m.flags.has('\\NonExistent'))
    .map((m) => ({
      path: m.path,
      name: m.name,
      delimiter: m.delimiter,
      specialUse: specialUseOf(m),
      total: m.status?.messages ?? null,
      unseen: m.status?.unseen ?? null,
    }));
}

/** Pastas que toda conta IMAP tem no app, como no Thunderbird: criadas no servidor se faltarem. */
export const STANDARD_FOLDERS = ['junk', 'archive'] as const;

/**
 * Lista as pastas e garante Spam e Arquivo. Servidor que não deixa criar (permissão, cota) segue
 * com o que tem: a pasta é criada de novo na primeira vez que for usada.
 */
export async function listMailboxes(client: ImapFlow): Promise<MailboxInfo[]> {
  let boxes = await listRaw(client);
  const missing = STANDARD_FOLDERS.filter((use) => !boxes.some((b) => b.specialUse === use));
  if (!missing.length) return boxes;
  let created = false;
  for (const use of missing) {
    const path = pathFor(boxes, STANDARD_NAMES[use]);
    if (
      await client.mailboxCreate(path).then(
        () => true,
        () => false,
      )
    )
      created = true;
  }
  if (created) boxes = await listRaw(client);
  return boxes;
}

/** Nomes das pastas criadas pelo app (o servidor e outros programas reconhecem). */
const STANDARD_NAMES = { junk: 'Junk', trash: 'Trash', sent: 'Sent', archive: 'Archive' } as const;

const delimiterOf = (boxes: readonly MailboxInfo[]) => boxes.find((b) => b.delimiter)?.delimiter ?? '/';

/** Caminho de uma pasta nova no nível de cima. Servidores no estilo cPanel exigem INBOX.Nome. */
function pathFor(boxes: readonly MailboxInfo[], name: string): string {
  const d = delimiterOf(boxes);
  const nested = boxes.some((b) => b.path.toUpperCase().startsWith('INBOX' + d));
  return nested ? `INBOX${d}${name}` : name;
}

async function findMailbox(client: ImapFlow, use: Exclude<SpecialUse, null>): Promise<string | null> {
  const boxes = await listRaw(client);
  return boxes.find((b) => b.specialUse === use)?.path ?? null;
}

/** Garante que exista a pasta (Spam, Lixeira, Enviados, Arquivo), criando-a se necessário. */
async function ensureMailbox(client: ImapFlow, use: 'junk' | 'trash' | 'sent' | 'archive'): Promise<string> {
  const found = await findMailbox(client, use);
  if (found) return found;
  const path = pathFor(await listRaw(client), STANDARD_NAMES[use]);
  await client.mailboxCreate(path).catch(() => undefined);
  return path;
}

/** Pastas que o app não deixa renomear nem apagar (as do sistema). */
function isProtected(box: MailboxInfo | undefined): boolean {
  return !box || box.path.toUpperCase() === 'INBOX' || box.specialUse !== null;
}

/** Criar, renomear e apagar pastas, como no Thunderbird. */
export async function manageFolder(
  client: ImapFlow,
  op:
    | { do: 'create'; name: string; parent?: string }
    | { do: 'rename'; path: string; name: string }
    | { do: 'delete'; path: string },
): Promise<MailResponses['folder']> {
  const boxes = await listRaw(client);
  const all = await client.list();
  const exists = (path: string) => all.some((b) => b.path.toLowerCase() === path.toLowerCase());
  const d = delimiterOf(boxes);
  let path: string | null = null;
  if (op.do === 'create') {
    if (op.parent && !all.some((b) => b.path === op.parent))
      throw new MailError('MAILBOX_NOT_FOUND', 'A pasta onde criar não existe mais. Atualize a lista.');
    path = op.parent ? `${op.parent}${d}${op.name}` : pathFor(boxes, op.name);
    if (exists(path)) throw new MailError('BAD_REQUEST', `Já existe uma pasta “${op.name}” aí.`);
    await client.mailboxCreate(path).catch((e: unknown) => {
      throw new MailError(
        'BAD_REQUEST',
        `O servidor não deixou criar a pasta (${String((e as Error).message ?? e).slice(0, 120)}).`,
      );
    });
  } else {
    const box = boxes.find((b) => b.path === op.path);
    if (!box) throw new MailError('MAILBOX_NOT_FOUND', 'Pasta não encontrada no servidor. Atualize a lista.');
    if (isProtected(box))
      throw new MailError(
        'BAD_REQUEST',
        'As pastas do sistema (Entrada, Spam, Enviados, Lixeira, Arquivo) não podem ser renomeadas nem apagadas.',
      );
    const children = all.filter((b) => b.path.startsWith(op.path + d));
    if (op.do === 'rename') {
      const cut = op.path.lastIndexOf(d);
      path = cut >= 0 ? `${op.path.slice(0, cut)}${d}${op.name}` : op.name;
      if (path === op.path) return { path, mailboxes: boxes };
      if (exists(path)) throw new MailError('BAD_REQUEST', `Já existe uma pasta “${op.name}” aí.`);
      await client.mailboxRename(op.path, path);
    } else {
      if (children.length)
        throw new MailError('BAD_REQUEST', 'A pasta tem subpastas. Apague ou mova as subpastas antes.');
      // Como no Thunderbird: as mensagens vão para a Lixeira antes de a pasta sumir.
      if (box.total) {
        const trash = await ensureMailbox(client, 'trash');
        const lock = await client.getMailboxLock(op.path);
        try {
          await client.messageMove('1:*', trash);
        } finally {
          lock.release();
        }
      }
      await client.mailboxDelete(op.path);
    }
  }
  return { path, mailboxes: await listMailboxes(client) };
}

const flagsOf = (f: Set<string> | undefined) => (f ? [...f] : []);
const dateOf = (d: Date | string | undefined) => (d ? new Date(d).toISOString() : null);

export async function syncMailbox(client: ImapFlow, mailbox: string): Promise<MailResponses['sync']> {
  const lock = await client.getMailboxLock(mailbox, { readOnly: true }).catch(() => {
    throw new MailError('MAILBOX_NOT_FOUND', `Pasta “${mailbox}” não encontrada no servidor.`);
  });
  try {
    const box = client.mailbox;
    if (!box) throw new MailError('MAILBOX_NOT_FOUND', `Pasta “${mailbox}” não encontrada.`);
    const total = box.exists;
    const messages: RemoteMessageMeta[] = [];
    if (total > 0) {
      const first = Math.max(1, total - MAIL_LIMITS.syncMetadataLimit + 1);
      for await (const msg of client.fetch(`${first}:*`, {
        uid: true,
        flags: true,
        size: true,
        internalDate: true,
      })) {
        messages.push({
          uid: msg.uid,
          flags: flagsOf(msg.flags),
          size: msg.size ?? 0,
          internalDate: dateOf(msg.internalDate),
        });
      }
    }
    return {
      uidValidity: String(box.uidValidity),
      total,
      messages: messages.sort((a, b) => a.uid - b.uid),
      truncated: total > MAIL_LIMITS.syncMetadataLimit,
    };
  } finally {
    lock.release();
  }
}

/**
 * Baixa mensagens completas respeitando o limite de tamanho da resposta.
 * O que não couber volta em `remaining` para o navegador pedir de novo.
 */
export async function fetchMessages(
  client: ImapFlow,
  mailbox: string,
  uids: number[],
): Promise<MailResponses['fetch']> {
  const lock = await client.getMailboxLock(mailbox, { readOnly: true }).catch(() => {
    throw new MailError('MAILBOX_NOT_FOUND', `Pasta “${mailbox}” não encontrada no servidor.`);
  });
  try {
    const wanted = [...new Set(uids)].sort((a, b) => a - b);
    const sizes = new Map<number, number>();
    for await (const m of client.fetch(wanted, { uid: true, size: true }, { uid: true }))
      sizes.set(m.uid, m.size ?? 0);

    const budget = MAIL_LIMITS.maxResponseRawBytes;
    const batch: number[] = [];
    const remaining: number[] = [];
    let used = 0;
    for (const uid of wanted) {
      if (!sizes.has(uid)) continue; // apagada no servidor nesse meio-tempo
      const size = Math.min(sizes.get(uid)!, budget);
      if (batch.length && used + size > budget) remaining.push(uid);
      else {
        batch.push(uid);
        used += size;
      }
    }

    const messages: FetchedMessage[] = [];
    if (batch.length) {
      for await (const m of client.fetch(
        batch,
        { uid: true, flags: true, size: true, internalDate: true, source: true },
        { uid: true },
      )) {
        let source = m.source ?? Buffer.alloc(0);
        let trimmed = false;
        if (source.length > budget) {
          source = trimLargeMessage(source, budget);
          trimmed = true;
        }
        messages.push({
          uid: m.uid,
          flags: flagsOf(m.flags),
          size: m.size ?? source.length,
          internalDate: dateOf(m.internalDate),
          sourceBase64: source.toString('base64'),
          trimmed,
        });
      }
    }
    return { messages, remaining };
  } finally {
    lock.release();
  }
}

export async function applyAction(
  client: ImapFlow,
  mailbox: string,
  uids: number[],
  action: MailAction,
  destination?: string,
): Promise<MailResponses['action']> {
  let target: string | null = null;
  if (action === 'junk') target = await ensureMailbox(client, 'junk');
  if (action === 'trash') target = await ensureMailbox(client, 'trash');
  if (action === 'archive') target = await ensureMailbox(client, 'archive');
  if (action === 'move') {
    if (!destination) throw new MailError('BAD_REQUEST', 'Informe a pasta de destino.');
    target = destination;
  }
  if (target && target === mailbox) return { done: 0, movedTo: target };

  const lock = await client.getMailboxLock(mailbox).catch(() => {
    throw new MailError('MAILBOX_NOT_FOUND', `Pasta “${mailbox}” não encontrada no servidor.`);
  });
  try {
    switch (action) {
      case 'seen':
        await client.messageFlagsAdd(uids, ['\\Seen'], { uid: true });
        break;
      case 'unseen':
        await client.messageFlagsRemove(uids, ['\\Seen'], { uid: true });
        break;
      case 'delete':
        await client.messageDelete(uids, { uid: true });
        break;
      default: {
        const moved = await client.messageMove(uids, target!, { uid: true });
        if (moved === false) throw new MailError('INTERNAL', 'O servidor não conseguiu mover as mensagens.');
      }
    }
    return { done: uids.length, movedTo: target };
  } finally {
    lock.release();
  }
}

export async function appendToSent(client: ImapFlow, raw: Buffer): Promise<string | null> {
  const sent = await ensureMailbox(client, 'sent');
  const result = await client.append(sent, raw, ['\\Seen']);
  return result ? sent : null;
}
