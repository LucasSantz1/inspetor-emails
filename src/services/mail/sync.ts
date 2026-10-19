import type {
  FetchedMessage,
  MailAccountConnection,
  MailboxInfo,
  RemoteMessageMeta,
} from '@/shared/mail-api';
import { MAIL_LIMITS } from '@/shared/mail-limits';
import { sha256Hex } from '@/services/file-intake';
import type { Folder, FolderRepository, NewMessageInput, StoredMessage } from '@/storage';
import { callMail, type Fetcher } from './api-client';
import { mailboxTitle } from './mailbox-names';

/** Na primeira sincronização baixa só as mais recentes; o resto vem sob demanda. */
export const INITIAL_DOWNLOAD = 150;
export const MAX_DOWNLOAD_PER_RUN = 300;

export interface SyncProgress {
  readonly phase: 'listando' | 'baixando';
  readonly done: number;
  readonly total: number;
}

export interface SyncResult {
  readonly added: number;
  readonly removed: number;
  readonly flagsChanged: number;
  /** Mensagens que existem no servidor e ainda não foram baixadas (mais antigas). */
  readonly notDownloaded: number;
  readonly uidValidityChanged: boolean;
}

export interface SyncOptions {
  readonly repo: FolderRepository;
  readonly fetcher?: Fetcher;
  readonly onProgress?: (p: SyncProgress) => void;
  /** Baixar também mensagens mais antigas ainda não baixadas. */
  readonly older?: boolean;
  readonly signal?: AbortSignal;
}

const fileNameFor = (folder: Folder, m: RemoteMessageMeta) =>
  `${folder.source?.path ?? 'pasta'}#${m.uid}${m.internalDate ? ` (${m.internalDate.slice(0, 10)})` : ''}.eml`;

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Baixa as mensagens em lotes, respeitando o limite de tamanho por resposta. */
async function download(
  connection: MailAccountConnection,
  mailbox: string,
  uids: number[],
  options: SyncOptions,
  onBatch: (messages: FetchedMessage[]) => Promise<void>,
): Promise<void> {
  const queue = [...uids];
  let done = 0;
  while (queue.length) {
    options.signal?.throwIfAborted();
    const batch = queue.splice(0, MAIL_LIMITS.fetchBatchMaxUids);
    const result = await callMail('fetch', { account: connection, mailbox, uids: batch }, options.fetcher);
    queue.unshift(...result.remaining);
    done += result.messages.length;
    await onBatch(result.messages);
    options.onProgress?.({ phase: 'baixando', done, total: uids.length });
    if (!result.messages.length && result.remaining.length)
      throw new Error('O servidor não devolveu as mensagens pedidas.');
  }
}

/**
 * Sincroniza uma pasta espelhada: remove o que sumiu do servidor, atualiza marcadores
 * (lida/não lida) e baixa mensagens novas. Idempotente — pode ser chamada a qualquer momento.
 */
export async function syncFolder(
  folder: Folder,
  connection: MailAccountConnection,
  options: SyncOptions,
): Promise<SyncResult> {
  const source = folder.source;
  if (!source) throw new Error('Esta pasta não está ligada a uma conta de e-mail.');
  const { repo } = options;
  options.onProgress?.({ phase: 'listando', done: 0, total: 0 });

  const remote = await callMail('sync', { account: connection, mailbox: source.path }, options.fetcher);
  const uidValidityChanged = !!source.uidValidity && source.uidValidity !== remote.uidValidity;
  if (uidValidityChanged) await repo.clearFolder(folder.id);

  const local: StoredMessage[] = uidValidityChanged ? [] : await repo.listMessages(folder.id);
  const localUids = new Set(local.flatMap((m) => (m.remote ? [m.remote.uid] : [])));
  const serverUids = new Set(remote.messages.map((m) => m.uid));
  // No POP3 os identificadores não seguem a ordem de chegada e não há marcadores no servidor.
  const pop3 = remote.protocol === 'pop3';
  // A ordem de chegada é a posição na lista (o servidor devolve das mais antigas para as mais novas).
  const rank = new Map(remote.messages.map((m, i) => [m.uid, i] as const));
  const oldestListed = remote.messages[0]?.uid ?? 0;

  // Removidas no servidor (só entre as que o servidor listou, para não apagar as antigas fora da janela).
  const removedUids = [...localUids].filter(
    (uid) => !serverUids.has(uid) && (!remote.truncated || (!pop3 && uid >= oldestListed)),
  );
  const removed = await repo.deleteRemoteMessages(folder.id, removedUids);

  // No POP3, "lida" existe só neste navegador: o servidor não pode apagar esse estado.
  const flagUpdates = pop3
    ? new Map<number, string[]>()
    : new Map(remote.messages.filter((m) => localUids.has(m.uid)).map((m) => [m.uid, m.flags] as const));
  const flagsChanged = await repo.updateRemoteFlags(folder.id, flagUpdates);

  const missing = remote.messages
    .filter((m) => !localUids.has(m.uid))
    .sort((a, b) => rank.get(b.uid)! - rank.get(a.uid)!);
  const firstSync = !source.lastSyncAt || uidValidityChanged;
  const newestLocalRank = Math.max(-1, ...[...localUids].map((uid) => rank.get(uid) ?? -1));
  const newer = missing.filter((m) => rank.get(m.uid)! > newestLocalRank);
  const toDownload = options.older
    ? missing.slice(0, MAX_DOWNLOAD_PER_RUN)
    : firstSync
      ? missing.slice(0, INITIAL_DOWNLOAD)
      : newer.slice(0, MAX_DOWNLOAD_PER_RUN);

  let added = 0;
  if (toDownload.length) {
    const metaByUid = new Map(remote.messages.map((m) => [m.uid, m]));
    await download(
      connection,
      source.path,
      toDownload.map((m) => m.uid),
      options,
      async (messages) => {
        const inputs: NewMessageInput[] = [];
        for (const m of messages) {
          const bytes = base64ToBytes(m.sourceBase64);
          inputs.push({
            fileName: fileNameFor(folder, metaByUid.get(m.uid) ?? m),
            bytes,
            sha256: await sha256Hex(bytes),
            remote: { uid: m.uid, flags: m.flags, trimmed: m.trimmed },
          });
        }
        added += (await repo.addMessages(folder.id, inputs)).added.length;
      },
    );
  }

  const downloadedNow = new Set(toDownload.map((m) => m.uid));
  const notDownloaded =
    missing.filter((m) => !downloadedNow.has(m.uid)).length +
    (remote.truncated ? remote.total - remote.messages.length : 0);
  await repo.updateFolder(folder.id, {
    source: {
      uidValidity: remote.uidValidity,
      lastSyncAt: Date.now(),
      serverTotal: remote.total,
      serverUnseen: pop3 ? null : remote.messages.filter((m) => !m.flags.includes('\\Seen')).length,
    },
  });
  return { added, removed, flagsChanged, notDownloaded, uidValidityChanged };
}

/**
 * Cria/atualiza as pastas locais que espelham as pastas da conta no servidor e remove as
 * que deixaram de existir. Devolve as pastas da conta.
 */
export async function reconcileMailboxes(
  accountId: string,
  mailboxes: readonly MailboxInfo[],
  repo: FolderRepository,
): Promise<Folder[]> {
  const existing = (await repo.listFolders()).filter((f) => f.source?.accountId === accountId);
  const byPath = new Map(existing.map((f) => [f.source!.path, f]));
  const result: Folder[] = [];
  for (const box of mailboxes) {
    const current = byPath.get(box.path);
    const patch = { serverTotal: box.total, serverUnseen: box.unseen, specialUse: box.specialUse };
    if (current) {
      result.push(await repo.updateFolder(current.id, { title: mailboxTitle(box), source: patch }));
      byPath.delete(box.path);
    } else {
      result.push(
        await repo.createFolder(mailboxTitle(box), {
          kind: 'imap',
          accountId,
          path: box.path,
          uidValidity: null,
          lastSyncAt: null,
          ...patch,
        }),
      );
    }
  }
  for (const gone of byPath.values()) await repo.deleteFolder(gone.id);
  return result;
}
