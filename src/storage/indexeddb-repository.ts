import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { decryptSecret, encryptSecret, generateSecretKey } from './secret-box';
import {
  DEFAULT_KDF_ITERATIONS,
  VAULT_RECORD_ID,
  VaultLockedError,
  changeVaultPassphrase,
  createVault,
  seal,
  unlockVault,
  unseal,
  type VaultRecord,
} from './vault';
import type {
  AccountRepository,
  AddMessagesResult,
  CachedAnalyses,
  CachedReading,
  Folder,
  FolderPatch,
  FolderRepository,
  EncryptedSecret,
  Integration,
  IntegrationInput,
  IntegrationRepository,
  MailAccount,
  MailAccountInput,
  NewMessageInput,
  RemoteSource,
  StoredMessage,
  StoredMessageMeta,
  StorageSummary,
  VaultRepository,
  VaultStatus,
} from './types';

export const DB_NAME = 'inspetor-emails';
const DB_VERSION = 4;
const SECRET_KEY_ID = 'contas';

interface InspectorDB extends DBSchema {
  folders: { key: string; value: Folder; indexes: { byUpdatedAt: number } };
  messages: {
    key: string;
    value: StoredMessage;
    indexes: { byFolder: string; byFolderAndKey: [string, string] };
  };
  accounts: { key: string; value: MailAccount };
  integrations: { key: string; value: Integration };
  keys: { key: string; value: { id: string; key: CryptoKey } | VaultRecord };
  readings: { key: string; value: ReadingRecord; indexes: { byFolder: string } };
  analyses: { key: string; value: AnalysesRecord };
}

/** Leitura guardada: aberta (`value`) ou cifrada pelo cofre (`sealed` + `sealedIv`). */
interface ReadingRecord {
  readonly id: string;
  readonly folderId: string;
  readonly sha256: string;
  readonly parserVersion: number;
  readonly value?: CachedReading['parsed'];
  readonly sealed?: ArrayBuffer;
  readonly sealedIv?: ArrayBuffer;
}

interface AnalysesRecord {
  readonly folderId: string;
  readonly value?: CachedAnalyses;
  readonly sealed?: ArrayBuffer;
  readonly sealedIv?: ArrayBuffer;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
/** JSON que devolve datas como Date (o campo `date` da leitura). */
const toJsonBytes = (value: unknown) => toArrayBuffer(encoder.encode(JSON.stringify(value)));
function fromJsonBytes<T>(bytes: ArrayBuffer): T {
  return JSON.parse(decoder.decode(bytes), (key, v: unknown) =>
    key === 'date' && typeof v === 'string' ? new Date(v) : v,
  ) as T;
}

export class FolderNotFoundError extends Error {
  constructor(id: string) {
    super(`Pasta não encontrada: ${id}`);
    this.name = 'FolderNotFoundError';
  }
}

const newId = () => crypto.randomUUID();
const sortFolders = (all: Folder[]) =>
  all.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);

/** Copia os bytes para um ArrayBuffer próprio (evita guardar uma "view" de buffer maior). */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

const dedupeKeyOf = (input: NewMessageInput) =>
  input.remote ? `uid:${input.remote.uid}` : `sha:${input.sha256}`;

const isVaultRecord = (v: unknown): v is VaultRecord =>
  !!v && typeof v === 'object' && (v as { id?: string }).id === VAULT_RECORD_ID;

/** Mensagens são cifradas em lotes ao ativar o cofre (memória limitada). */
const SEAL_BATCH = 40;

export interface RepositoryOptions {
  /** Iterações do PBKDF2 do cofre. Só os testes usam um valor menor. */
  readonly kdfIterations?: number;
}

export class IndexedDbFolderRepository
  implements FolderRepository, AccountRepository, IntegrationRepository, VaultRepository
{
  private dbPromise: Promise<IDBPDatabase<InspectorDB>> | null = null;
  /** Chave de dados do cofre, só em memória e só enquanto desbloqueado. */
  private unlockedKey: CryptoKey | null = null;

  constructor(
    private readonly dbName = DB_NAME,
    private readonly options: RepositoryOptions = {},
  ) {}

  private db(): Promise<IDBPDatabase<InspectorDB>> {
    this.dbPromise ??= openDB<InspectorDB>(this.dbName, DB_VERSION, {
      async upgrade(db, oldVersion, _newVersion, tx) {
        // Migrações incrementais: cada bloco leva o banco de uma versão para a seguinte.
        if (oldVersion < 1) {
          const folders = db.createObjectStore('folders', { keyPath: 'id' });
          folders.createIndex('byUpdatedAt', 'updatedAt');
          const messages = db.createObjectStore('messages', { keyPath: 'id' });
          messages.createIndex('byFolder', 'folderId');
        }
        if (oldVersion < 2) {
          // v2: contas de e-mail + chave de duplicidade genérica (hash ou UID do servidor).
          db.createObjectStore('accounts', { keyPath: 'id' });
          db.createObjectStore('keys', { keyPath: 'id' });
          const messages = tx.objectStore('messages');
          const legacy = messages as unknown as IDBObjectStore & { indexNames: DOMStringList };
          if (legacy.indexNames.contains('byFolderAndHash')) {
            (messages as unknown as { deleteIndex(name: string): void }).deleteIndex('byFolderAndHash');
          }
          let cursor = await messages.openCursor();
          while (cursor) {
            const value = cursor.value as StoredMessage & { dedupeKey?: string };
            if (!value.dedupeKey) await cursor.update({ ...value, dedupeKey: `sha:${value.sha256}` });
            cursor = await cursor.continue();
          }
          messages.createIndex('byFolderAndKey', ['folderId', 'dedupeKey'], { unique: true });
        }
        if (oldVersion < 3) {
          // v3: integrações com CRM (chaves cifradas com a mesma chave das contas).
          db.createObjectStore('integrations', { keyPath: 'id' });
        }
        if (oldVersion < 4) {
          // v4: leituras e análises guardadas (PLT-03), para abrir pastas sem reprocessar.
          const readings = db.createObjectStore('readings', { keyPath: 'id' });
          readings.createIndex('byFolder', 'folderId');
          db.createObjectStore('analyses', { keyPath: 'folderId' });
        }
      },
    });
    return this.dbPromise;
  }

  /* ---------------- pastas ---------------- */

  async listFolders(): Promise<Folder[]> {
    return sortFolders(await (await this.db()).getAll('folders'));
  }

  async getFolder(id: string): Promise<Folder | undefined> {
    return (await this.db()).get('folders', id);
  }

  async createFolder(title: string, source?: RemoteSource): Promise<Folder> {
    const now = Date.now();
    const folder: Folder = {
      id: newId(),
      title: title.trim() || 'Nova pasta',
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
      levelCounts: {},
      pinned: false,
      ...(source ? { source } : {}),
    };
    await (await this.db()).add('folders', folder);
    return folder;
  }

  async updateFolder(id: string, patch: FolderPatch): Promise<Folder> {
    const db = await this.db();
    const tx = db.transaction('folders', 'readwrite');
    const current = await tx.store.get(id);
    if (!current) throw new FolderNotFoundError(id);
    const touchesContent = patch.title !== undefined || patch.pinned !== undefined;
    const { source: sourcePatch, ...rest } = patch;
    const next: Folder = {
      ...current,
      ...rest,
      title: patch.title !== undefined ? patch.title.trim() || current.title : current.title,
      updatedAt: touchesContent ? Date.now() : current.updatedAt,
      ...(current.source && sourcePatch ? { source: { ...current.source, ...sourcePatch } } : {}),
    };
    await tx.store.put(next);
    await tx.done;
    return next;
  }

  async deleteFolder(id: string): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(['folders', 'messages', 'readings', 'analyses'], 'readwrite');
    const keys = await tx.objectStore('messages').index('byFolder').getAllKeys(id);
    const readingKeys = await tx.objectStore('readings').index('byFolder').getAllKeys(id);
    await Promise.all([
      ...keys.map((k) => tx.objectStore('messages').delete(k)),
      ...readingKeys.map((k) => tx.objectStore('readings').delete(k)),
      tx.objectStore('analyses').delete(id),
      tx.objectStore('folders').delete(id),
    ]);
    await tx.done;
  }

  async clearFolder(folderId: string): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(['folders', 'messages', 'readings', 'analyses'], 'readwrite');
    const keys = await tx.objectStore('messages').index('byFolder').getAllKeys(folderId);
    const readingKeys = await tx.objectStore('readings').index('byFolder').getAllKeys(folderId);
    await Promise.all([
      ...keys.map((k) => tx.objectStore('messages').delete(k)),
      ...readingKeys.map((k) => tx.objectStore('readings').delete(k)),
      tx.objectStore('analyses').delete(folderId),
    ]);
    const folder = await tx.objectStore('folders').get(folderId);
    if (folder) await tx.objectStore('folders').put({ ...folder, messageCount: 0, levelCounts: {} });
    await tx.done;
  }

  /* ---------------- mensagens ---------------- */

  async listMessages(folderId: string): Promise<StoredMessage[]> {
    const all = await (await this.db()).getAllFromIndex('messages', 'byFolder', folderId);
    const opened = all.some((m) => m.sealedIv) ? await this.openMessages(all) : all;
    return opened.sort((a, b) => a.addedAt - b.addedAt || a.fileName.localeCompare(b.fileName));
  }

  /** Decifra o conteúdo das mensagens guardadas com o cofre (exige o cofre desbloqueado). */
  private async openMessages(list: StoredMessage[]): Promise<StoredMessage[]> {
    const key = await this.dataKey();
    return Promise.all(
      list.map(async (m) => {
        if (!m.sealedIv) return m;
        const { sealedIv: _iv, ...rest } = m;
        return { ...rest, raw: await unseal(key, { iv: m.sealedIv, data: m.raw }) };
      }),
    );
  }

  async addMessages(folderId: string, inputs: readonly NewMessageInput[]): Promise<AddMessagesResult> {
    const db = await this.db();
    // Com o cofre ativo, o conteúdo é cifrado antes de abrir a transação (cifrar no meio dela
    // a encerraria). Bloqueado, a gravação falha com VaultLockedError — nada fica aberto.
    const vaultKey = (await this.vaultRecord()) ? await this.dataKey() : null;
    const sealedByIndex = vaultKey
      ? await Promise.all(inputs.map((i) => seal(vaultKey, toArrayBuffer(i.bytes))))
      : null;
    const tx = db.transaction(['folders', 'messages'], 'readwrite');
    const folders = tx.objectStore('folders');
    const messages = tx.objectStore('messages');
    const folder = await folders.get(folderId);
    if (!folder) throw new FolderNotFoundError(folderId);

    const added: StoredMessageMeta[] = [];
    const duplicates: string[] = [];
    const seenInBatch = new Set<string>();
    const now = Date.now();
    for (const input of inputs) {
      const dedupeKey = dedupeKeyOf(input);
      const exists =
        seenInBatch.has(dedupeKey) || (await messages.index('byFolderAndKey').getKey([folderId, dedupeKey]));
      if (exists) {
        duplicates.push(input.fileName);
        continue;
      }
      seenInBatch.add(dedupeKey);
      const sealed = sealedByIndex?.[inputs.indexOf(input)];
      const record: StoredMessage = {
        id: newId(),
        folderId,
        fileName: input.fileName,
        size: input.bytes.byteLength,
        sha256: input.sha256,
        dedupeKey,
        addedAt: now,
        raw: sealed ? sealed.data : toArrayBuffer(input.bytes),
        ...(sealed ? { sealedIv: sealed.iv } : {}),
        ...(input.remote ? { remote: input.remote } : {}),
      };
      await messages.add(record);
      const { raw: _raw, sealedIv: _sealedIv, ...meta } = record;
      added.push(meta);
    }
    // Pastas de contas não "sobem" no histórico a cada sincronização.
    await folders.put({
      ...folder,
      messageCount: folder.messageCount + added.length,
      updatedAt: folder.source ? folder.updatedAt : now,
    });
    await tx.done;
    return { added, duplicates };
  }

  async deleteMessage(messageId: string): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(['folders', 'messages', 'readings'], 'readwrite');
    const message = await tx.objectStore('messages').get(messageId);
    await tx.objectStore('readings').delete(messageId);
    if (message) {
      await tx.objectStore('messages').delete(messageId);
      const folder = await tx.objectStore('folders').get(message.folderId);
      if (folder) {
        await tx.objectStore('folders').put({
          ...folder,
          messageCount: Math.max(0, folder.messageCount - 1),
          updatedAt: folder.source ? folder.updatedAt : Date.now(),
        });
      }
    }
    await tx.done;
  }

  async deleteRemoteMessages(folderId: string, uids: readonly number[]): Promise<number> {
    if (!uids.length) return 0;
    const db = await this.db();
    const tx = db.transaction(['folders', 'messages', 'readings'], 'readwrite');
    const index = tx.objectStore('messages').index('byFolderAndKey');
    let removed = 0;
    for (const uid of uids) {
      const key = await index.getKey([folderId, `uid:${uid}`]);
      if (key) {
        await tx.objectStore('messages').delete(key);
        await tx.objectStore('readings').delete(key);
        removed++;
      }
    }
    const folder = await tx.objectStore('folders').get(folderId);
    if (folder)
      await tx
        .objectStore('folders')
        .put({ ...folder, messageCount: Math.max(0, folder.messageCount - removed) });
    await tx.done;
    return removed;
  }

  async updateRemoteFlags(folderId: string, flags: ReadonlyMap<number, readonly string[]>): Promise<number> {
    if (!flags.size) return 0;
    const db = await this.db();
    const tx = db.transaction('messages', 'readwrite');
    let changed = 0;
    let cursor = await tx.store.index('byFolder').openCursor(folderId);
    while (cursor) {
      const m = cursor.value;
      const next = m.remote && flags.get(m.remote.uid);
      if (m.remote && next && next.join(' ') !== m.remote.flags.join(' ')) {
        await cursor.update({ ...m, remote: { ...m.remote, flags: [...next] } });
        changed++;
      }
      cursor = await cursor.continue();
    }
    await tx.done;
    return changed;
  }

  /* ---------------- leituras e análises guardadas (PLT-03) ---------------- */

  async listMessageMetas(folderId: string): Promise<StoredMessageMeta[]> {
    const all = await (await this.db()).getAllFromIndex('messages', 'byFolder', folderId);
    return all
      .map(({ raw: _raw, sealedIv: _iv, ...meta }) => meta)
      .sort((a, b) => a.addedAt - b.addedAt || a.fileName.localeCompare(b.fileName));
  }

  async getMessageBytes(ids: readonly string[]): Promise<Map<string, ArrayBuffer>> {
    const db = await this.db();
    const found = (await Promise.all(ids.map((id) => db.get('messages', id)))).filter(
      (m): m is StoredMessage => !!m,
    );
    const opened = found.some((m) => m.sealedIv) ? await this.openMessages(found) : found;
    return new Map(opened.map((m) => [m.id, m.raw]));
  }

  /** Chave do cofre se ele estiver ativo (lança se bloqueado); null sem cofre. */
  private async contentKey(): Promise<CryptoKey | null> {
    return (await this.vaultRecord()) ? this.dataKey() : null;
  }

  async getReadings(folderId: string): Promise<Map<string, CachedReading>> {
    const records = await (await this.db()).getAllFromIndex('readings', 'byFolder', folderId);
    const key = records.some((r) => r.sealed) ? await this.dataKey() : null;
    const out = new Map<string, CachedReading>();
    for (const r of records) {
      let parsed = r.value;
      if (!parsed && r.sealed && r.sealedIv && key) {
        try {
          parsed = fromJsonBytes(await unseal(key, { iv: r.sealedIv, data: r.sealed }));
        } catch {
          continue; // leitura ilegível: é refeita a partir da mensagem
        }
      }
      if (parsed) out.set(r.id, { id: r.id, sha256: r.sha256, parserVersion: r.parserVersion, parsed });
    }
    return out;
  }

  async putReadings(folderId: string, readings: readonly CachedReading[]): Promise<void> {
    if (!readings.length) return;
    const key = await this.contentKey();
    const records: ReadingRecord[] = await Promise.all(
      readings.map(async (r) => {
        const base = { id: r.id, folderId, sha256: r.sha256, parserVersion: r.parserVersion };
        if (!key) return { ...base, value: r.parsed };
        const s = await seal(key, toJsonBytes(r.parsed));
        return { ...base, sealed: s.data, sealedIv: s.iv };
      }),
    );
    const tx = (await this.db()).transaction(['messages', 'readings'], 'readwrite');
    for (const record of records) {
      // Só guarda se a mensagem ainda existe (não ressuscita leitura de mensagem apagada).
      if (await tx.objectStore('messages').getKey(record.id)) await tx.objectStore('readings').put(record);
    }
    await tx.done;
  }

  async deleteReadings(ids: readonly string[]): Promise<void> {
    if (!ids.length) return;
    const tx = (await this.db()).transaction('readings', 'readwrite');
    await Promise.all(ids.map((id) => tx.store.delete(id)));
    await tx.done;
  }

  async getAnalyses(folderId: string): Promise<CachedAnalyses | undefined> {
    const record = await (await this.db()).get('analyses', folderId);
    if (!record) return undefined;
    if (record.value) return record.value;
    if (!record.sealed || !record.sealedIv) return undefined;
    try {
      return fromJsonBytes<CachedAnalyses>(
        await unseal(await this.dataKey(), { iv: record.sealedIv, data: record.sealed }),
      );
    } catch (e) {
      if (e instanceof VaultLockedError) throw e;
      return undefined;
    }
  }

  async putAnalyses(folderId: string, value: CachedAnalyses): Promise<void> {
    const key = await this.contentKey();
    const record: AnalysesRecord = key
      ? await seal(key, toJsonBytes(value)).then((s) => ({ folderId, sealed: s.data, sealedIv: s.iv }))
      : { folderId, value };
    const tx = (await this.db()).transaction(['folders', 'analyses'], 'readwrite');
    if (await tx.objectStore('folders').getKey(folderId)) await tx.objectStore('analyses').put(record);
    await tx.done;
  }

  /* ---------------- contas ---------------- */

  /* ---------------- chaves e cofre ---------------- */

  private async vaultRecord(): Promise<VaultRecord | undefined> {
    const value = await (await this.db()).get('keys', VAULT_RECORD_ID);
    return isVaultRecord(value) ? value : undefined;
  }

  /** Chave antiga (sem senha): não exportável, mas guardada no perfil do navegador. */
  private async legacyKey(create: boolean): Promise<CryptoKey | undefined> {
    const db = await this.db();
    const existing = await db.get('keys', SECRET_KEY_ID);
    if (existing && !isVaultRecord(existing)) return existing.key;
    if (!create) return undefined;
    const key = await generateSecretKey();
    await db.put('keys', { id: SECRET_KEY_ID, key });
    return key;
  }

  /** Chave que cifra os segredos: a do cofre (se ativo e desbloqueado) ou a antiga. */
  private async dataKey(): Promise<CryptoKey> {
    if (await this.vaultRecord()) {
      if (!this.unlockedKey) throw new VaultLockedError();
      return this.unlockedKey;
    }
    return (await this.legacyKey(true))!;
  }

  private async secretKey(): Promise<CryptoKey> {
    return this.dataKey();
  }

  async vaultStatus(): Promise<VaultStatus> {
    const enabled = !!(await this.vaultRecord());
    return { enabled, unlocked: enabled && !!this.unlockedKey };
  }

  async unlockVault(passphrase: string): Promise<void> {
    const record = await this.vaultRecord();
    if (!record) return;
    this.unlockedKey = await unlockVault(record, passphrase);
    await this.finishVaultMigration();
  }

  lockVault(): void {
    this.unlockedKey = null;
  }

  async changeVaultPassphrase(current: string, next: string): Promise<void> {
    const record = await this.vaultRecord();
    if (!record) throw new Error('O cofre não está ativo.');
    const updated = await changeVaultPassphrase(record, current, next);
    await (await this.db()).put('keys', updated);
  }

  /**
   * Ativa o cofre: cria a chave de dados, recifra as senhas das contas e as chaves de CRM e
   * cifra o conteúdo de todos os e-mails guardados. Seguro contra interrupção: o registro do
   * cofre e os segredos recifrados são gravados juntos; as mensagens têm marcação própria e o
   * que faltar é concluído no próximo desbloqueio.
   */
  async enableVault(passphrase: string, onProgress?: (done: number, total: number) => void): Promise<void> {
    if (await this.vaultRecord()) throw new Error('O cofre já está ativo.');
    const db = await this.db();
    const legacy = await this.legacyKey(false);
    const { record, dataKey } = await createVault(
      passphrase,
      this.options.kdfIterations ?? DEFAULT_KDF_ITERATIONS,
    );

    const accounts = await db.getAll('accounts');
    const integrations = await db.getAll('integrations');
    const recipher = async <T extends { secret?: EncryptedSecret | null }>(item: T): Promise<T> => {
      if (!item.secret || !legacy) return item;
      const plain = await decryptSecret(legacy, item.secret);
      return { ...item, secret: await encryptSecret(dataKey, plain) };
    };
    const newAccounts = await Promise.all(accounts.map(recipher));
    const newIntegrations = await Promise.all(integrations.map(recipher));

    const tx = db.transaction(['keys', 'accounts', 'integrations', 'readings', 'analyses'], 'readwrite');
    await Promise.all([
      // Leituras e análises guardadas sem cifra são apagadas; voltam cifradas ao abrir a pasta.
      tx.objectStore('readings').clear(),
      tx.objectStore('analyses').clear(),
      tx.objectStore('keys').put(record),
      ...newAccounts.map((a) => tx.objectStore('accounts').put(a)),
      ...newIntegrations.map((i) => tx.objectStore('integrations').put(i)),
    ]);
    await tx.done;
    this.unlockedKey = dataKey;
    await this.finishVaultMigration(onProgress);
  }

  /** Cifra as mensagens que ainda estão abertas e apaga a chave antiga. */
  private async finishVaultMigration(onProgress?: (done: number, total: number) => void): Promise<void> {
    const key = this.unlockedKey;
    if (!key) return;
    const db = await this.db();
    const ids = await db.getAllKeys('messages');
    let done = 0;
    for (let i = 0; i < ids.length; i += SEAL_BATCH) {
      const chunk = ids.slice(i, i + SEAL_BATCH);
      const values = await Promise.all(chunk.map((id) => db.get('messages', id)));
      const sealed = await Promise.all(
        values.map(async (m) => (m && !m.sealedIv ? { m, s: await seal(key, m.raw) } : null)),
      );
      const tx = db.transaction('messages', 'readwrite');
      for (const item of sealed) {
        if (!item) continue;
        // Relê dentro da transação: não ressuscita mensagem apagada nesse meio-tempo.
        const current = await tx.store.get(item.m.id);
        if (current && !current.sealedIv)
          await tx.store.put({ ...current, raw: item.s.data, sealedIv: item.s.iv });
      }
      await tx.done;
      done += chunk.length;
      onProgress?.(done, ids.length);
    }
    if (await this.legacyKey(false)) await db.delete('keys', SECRET_KEY_ID);
  }

  /** Resumo do que está guardado neste navegador (para a central de segurança). */
  async storageSummary(): Promise<StorageSummary> {
    const db = await this.db();
    const folders = await db.getAll('folders');
    let messages = 0;
    let bytes = 0;
    let sealed = 0;
    let cursor = await db.transaction('messages').store.openCursor();
    while (cursor) {
      messages++;
      bytes += cursor.value.size;
      if (cursor.value.sealedIv) sealed++;
      cursor = await cursor.continue();
    }
    return {
      fileFolders: folders.filter((f) => !f.source).length,
      accountFolders: folders.filter((f) => f.source).length,
      messages,
      sealedMessages: sealed,
      bytes,
    };
  }

  /** Apaga análises de arquivos sem uso há mais de `days` dias (minimização, LGPD art. 6º, III). */
  async deleteFileFoldersOlderThan(days: number, now = Date.now()): Promise<number> {
    const cutoff = now - days * 86_400_000;
    const old = (await (await this.db()).getAll('folders')).filter(
      (f) => !f.source && !f.pinned && f.updatedAt < cutoff,
    );
    for (const f of old) await this.deleteFolder(f.id);
    return old.length;
  }

  /** Fecha a conexão (necessário antes de apagar o banco inteiro). */
  async close(): Promise<void> {
    if (this.dbPromise) (await this.dbPromise).close();
    this.dbPromise = null;
    this.unlockedKey = null;
  }

  async listAccounts(): Promise<MailAccount[]> {
    const all = await (await this.db()).getAll('accounts');
    // Criadas no mesmo milissegundo: desempata pelo nome, para a ordem não depender do id aleatório.
    return all.sort((a, b) => a.createdAt - b.createdAt || a.label.localeCompare(b.label, 'pt-BR'));
  }

  async getAccount(id: string): Promise<MailAccount | undefined> {
    return (await this.db()).get('accounts', id);
  }

  async saveAccount(input: MailAccountInput, id?: string): Promise<MailAccount> {
    const db = await this.db();
    const current = id ? await db.get('accounts', id) : undefined;
    const onServer = !!(input.serverId || input.sharedId);
    if (!current && !input.password && !onServer) throw new Error('Informe a senha da conta.');
    const now = Date.now();
    const { password, ...data } = input;
    // Senha no servidor (PLT-08): a cópia deste navegador é apagada.
    const secret = onServer
      ? undefined
      : password
        ? await encryptSecret(await this.secretKey(), password)
        : current?.secret;
    if (!secret && !onServer) throw new Error('Informe a senha da conta.');
    const account: MailAccount = {
      ...data,
      id: current?.id ?? newId(),
      ...(secret ? { secret } : {}),
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
    await db.put('accounts', account);
    return account;
  }

  async readPassword(account: MailAccount): Promise<string> {
    if (!account.secret) throw new Error('A senha desta conta está guardada no servidor.');
    return decryptSecret(await this.secretKey(), account.secret);
  }

  async deleteAccount(id: string): Promise<void> {
    const db = await this.db();
    const folders = (await db.getAll('folders')).filter((f) => f.source?.accountId === id);
    for (const f of folders) await this.deleteFolder(f.id);
    await db.delete('accounts', id);
  }

  /* ---------------- integrações ---------------- */

  async listIntegrations(): Promise<Integration[]> {
    const all = await (await this.db()).getAll('integrations');
    // Criadas no mesmo milissegundo: desempata pelo nome, para a ordem não depender do id aleatório.
    return all.sort((a, b) => a.createdAt - b.createdAt || a.label.localeCompare(b.label, 'pt-BR'));
  }

  async readIntegrationSecrets(integration: Integration): Promise<Record<string, string>> {
    if (!integration.secret) return {};
    const key = await this.secretKey(); // bloqueado: lança VaultLockedError (não engole)
    try {
      const parsed = JSON.parse(await decryptSecret(key, integration.secret)) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  async saveIntegration(input: IntegrationInput, id?: string): Promise<Integration> {
    const db = await this.db();
    const current = id ? await db.get('integrations', id) : undefined;
    const secrets = current ? await this.readIntegrationSecrets(current) : {};
    for (const key of input.clearSecrets ?? []) delete secrets[key];
    for (const [key, value] of Object.entries(input.secrets ?? {}))
      if (value.trim()) secrets[key] = value.trim();
    const secretKeys = Object.keys(secrets).sort();
    const now = Date.now();
    const integration: Integration = {
      id: current?.id ?? newId(),
      provider: input.provider,
      label: input.label.trim() || input.provider,
      settings: Object.fromEntries(
        Object.entries(input.settings)
          .filter(([, v]) => v.trim())
          .map(([k, v]) => [k, v.trim()]),
      ),
      secret: secretKeys.length ? await encryptSecret(await this.secretKey(), JSON.stringify(secrets)) : null,
      secretKeys,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
    await db.put('integrations', integration);
    return integration;
  }

  async deleteIntegration(id: string): Promise<void> {
    await (await this.db()).delete('integrations', id);
  }
}
