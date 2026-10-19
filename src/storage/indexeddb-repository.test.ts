import { IndexedDbFolderRepository } from './indexeddb-repository';

const bytes = (s: string) => new TextEncoder().encode(s);
let repo: IndexedDbFolderRepository;
let dbCounter = 0;

beforeEach(() => {
  repo = new IndexedDbFolderRepository(`teste-${++dbCounter}`);
});

describe('IndexedDbFolderRepository', () => {
  it('cria, renomeia e lista pastas (mais recentes e fixadas primeiro)', async () => {
    const a = await repo.createFolder('Lote A');
    await new Promise((r) => setTimeout(r, 2));
    const b = await repo.createFolder('  ');
    expect(b.title).toBe('Nova pasta');

    const renamed = await repo.updateFolder(a.id, { title: 'Clientes julho' });
    expect(renamed.title).toBe('Clientes julho');
    expect((await repo.listFolders()).map((f) => f.id)).toEqual([a.id, b.id]);

    await repo.updateFolder(b.id, { pinned: true });
    expect((await repo.listFolders())[0]!.id).toBe(b.id);
  });

  it('ignora título vazio ao renomear', async () => {
    const f = await repo.createFolder('Original');
    expect((await repo.updateFolder(f.id, { title: '   ' })).title).toBe('Original');
  });

  it('guarda mensagens, evita duplicadas e atualiza a contagem', async () => {
    const f = await repo.createFolder('Lote');
    const r1 = await repo.addMessages(f.id, [
      { fileName: 'a', bytes: bytes('A'), sha256: 'h1' },
      { fileName: 'b', bytes: bytes('B'), sha256: 'h2' },
      { fileName: 'b-copia', bytes: bytes('B'), sha256: 'h2' },
    ]);
    expect(r1.added).toHaveLength(2);
    expect(r1.duplicates).toEqual(['b-copia']);

    const r2 = await repo.addMessages(f.id, [{ fileName: 'a-de-novo', bytes: bytes('A'), sha256: 'h1' }]);
    expect(r2.duplicates).toEqual(['a-de-novo']);

    const stored = await repo.listMessages(f.id);
    expect(stored.map((m) => m.fileName)).toEqual(['a', 'b']);
    expect(new TextDecoder().decode(stored[0]!.raw)).toBe('A');
    expect((await repo.getFolder(f.id))!.messageCount).toBe(2);
  });

  it('o mesmo arquivo pode estar em pastas diferentes', async () => {
    const f1 = await repo.createFolder('1');
    const f2 = await repo.createFolder('2');
    await repo.addMessages(f1.id, [{ fileName: 'a', bytes: bytes('A'), sha256: 'h' }]);
    const r = await repo.addMessages(f2.id, [{ fileName: 'a', bytes: bytes('A'), sha256: 'h' }]);
    expect(r.added).toHaveLength(1);
  });

  it('exclui mensagem e pasta (em cascata)', async () => {
    const f = await repo.createFolder('Lote');
    const { added } = await repo.addMessages(f.id, [
      { fileName: 'a', bytes: bytes('A'), sha256: 'h1' },
      { fileName: 'b', bytes: bytes('B'), sha256: 'h2' },
    ]);
    await repo.deleteMessage(added[0]!.id);
    expect((await repo.getFolder(f.id))!.messageCount).toBe(1);

    await repo.deleteFolder(f.id);
    expect(await repo.getFolder(f.id)).toBeUndefined();
    expect(await repo.listMessages(f.id)).toEqual([]);
  });

  it('falha ao adicionar em pasta inexistente', async () => {
    await expect(repo.addMessages('nao-existe', [])).rejects.toThrow('Pasta não encontrada');
  });
});

describe('contas e migração', () => {
  it('guarda a senha cifrada e recupera', async () => {
    const r = new IndexedDbFolderRepository(`contas-${++dbCounter}`);
    const account = await r.saveAccount({
      label: 'Contato',
      displayName: 'GM Imobiliária',
      email: 'contato@ex.com.br',
      imap: { host: 'mail.ex.com.br', port: 993, secure: true, user: 'contato@ex.com.br' },
      smtp: { host: 'mail.ex.com.br', port: 465, secure: true, user: 'contato@ex.com.br' },
      allowInvalidCertificate: false,
      password: 'senha-super-secreta',
    });
    expect(JSON.stringify(account)).not.toContain('senha-super-secreta');
    expect(await r.readPassword(account)).toBe('senha-super-secreta');
    // edição sem senha mantém a atual
    const edited = await r.saveAccount({ ...account, label: 'Comercial' }, account.id);
    expect(edited.label).toBe('Comercial');
    expect(await r.readPassword(edited)).toBe('senha-super-secreta');
  });

  it('excluir conta remove as pastas espelhadas dela', async () => {
    const r = new IndexedDbFolderRepository(`contas-${++dbCounter}`);
    const acc = await r.saveAccount({
      label: 'A',
      displayName: '',
      email: 'a@ex.com',
      imap: { host: 'h', port: 993, secure: true, user: 'a' },
      smtp: { host: 'h', port: 465, secure: true, user: 'a' },
      allowInvalidCertificate: false,
      password: 'p',
    });
    const src = {
      kind: 'imap' as const,
      accountId: acc.id,
      path: 'INBOX',
      specialUse: 'inbox' as const,
      uidValidity: null,
      lastSyncAt: null,
      serverTotal: null,
      serverUnseen: null,
    };
    const remote = await r.createFolder('Caixa de entrada', src);
    const local = await r.createFolder('Lote local');
    await r.addMessages(remote.id, [
      { fileName: 'm', bytes: bytes('x'), sha256: 'h', remote: { uid: 7, flags: [], trimmed: false } },
    ]);
    await r.deleteAccount(acc.id);
    expect((await r.listFolders()).map((f) => f.id)).toEqual([local.id]);
    expect(await r.listMessages(remote.id)).toEqual([]);
  });

  it('mensagens do servidor: duplicidade por UID, flags e remoção', async () => {
    const r = new IndexedDbFolderRepository(`contas-${++dbCounter}`);
    const f = await r.createFolder('X');
    const add = (uid: number) =>
      r.addMessages(f.id, [
        {
          fileName: String(uid),
          bytes: bytes('mesmo conteúdo'),
          sha256: 'igual',
          remote: { uid, flags: [], trimmed: false },
        },
      ]);
    expect((await add(1)).added).toHaveLength(1);
    expect((await add(2)).added).toHaveLength(1); // mesmo conteúdo, UID diferente: ambos ficam
    expect((await add(1)).duplicates).toEqual(['1']);
    expect(await r.updateRemoteFlags(f.id, new Map([[2, ['\\Seen']]]))).toBe(1);
    expect(await r.deleteRemoteMessages(f.id, [1, 99])).toBe(1);
    const left = await r.listMessages(f.id);
    expect(left.map((m) => [m.remote!.uid, m.remote!.flags])).toEqual([[2, ['\\Seen']]]);
    expect((await r.getFolder(f.id))!.messageCount).toBe(1);
  });

  it('migra um banco da versão 1 sem perder dados', async () => {
    const { openDB } = await import('idb');
    const name = `migracao-${++dbCounter}`;
    const v1 = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('folders', { keyPath: 'id' }).createIndex('byUpdatedAt', 'updatedAt');
        const m = db.createObjectStore('messages', { keyPath: 'id' });
        m.createIndex('byFolder', 'folderId');
        m.createIndex('byFolderAndHash', ['folderId', 'sha256'], { unique: true });
      },
    });
    await v1.put('folders', {
      id: 'f1',
      title: 'Antiga',
      createdAt: 1,
      updatedAt: 1,
      messageCount: 1,
      levelCounts: {},
      pinned: false,
    });
    await v1.put('messages', {
      id: 'm1',
      folderId: 'f1',
      fileName: 'a.eml',
      size: 1,
      sha256: 'abc',
      addedAt: 1,
      raw: new ArrayBuffer(1),
    });
    v1.close();

    const r = new IndexedDbFolderRepository(name);
    const [msg] = await r.listMessages('f1');
    expect(msg).toMatchObject({ id: 'm1', dedupeKey: 'sha:abc' });
    const dup = await r.addMessages('f1', [{ fileName: 'b.eml', bytes: bytes('x'), sha256: 'abc' }]);
    expect(dup.duplicates).toEqual(['b.eml']);
    expect(await r.listAccounts()).toEqual([]);
  });
});
