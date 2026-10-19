import { IndexedDbFolderRepository } from '@/storage/indexeddb-repository';
import { createAccountsStore } from './accounts-store';

const okFetch = vi.fn(
  async () => new Response(JSON.stringify({ ok: true, data: { mailboxes: [] } }), { status: 200 }),
);

describe('assinatura da conta (PRD-10)', () => {
  beforeEach(() => vi.stubGlobal('fetch', okFetch));
  afterEach(() => vi.unstubAllGlobals());

  it('é salva com a conta e entra no e-mail novo, e troca ao mudar o "De"', async () => {
    const repo = new IndexedDbFolderRepository(`assinatura-${Math.random()}`, { kdfIterations: 1000 });
    const store = createAccountsStore(repo, repo);
    const base = {
      label: 'Paula',
      displayName: 'Paula',
      email: 'paula@exemplo.com.br',
      password: 'segredo',
      protocol: 'imap' as const,
      imap: { host: 'imap.exemplo.com.br', port: 993, secure: true, user: 'paula' },
      smtp: { host: 'smtp.exemplo.com.br', port: 465, secure: true, user: 'paula' },
      allowInvalidCertificate: false,
    };
    const paula = await store
      .getState()
      .saveAccount({ ...base, signature: { text: 'Paula\nCorretora', withLogo: true } });
    const rui = await store.getState().saveAccount({
      ...base,
      email: 'rui@exemplo.com.br',
      label: 'Rui',
      signature: { text: 'Rui', withLogo: false },
    });
    expect((await repo.getAccount(paula.id))!.signature).toEqual({
      text: 'Paula\nCorretora',
      withLogo: true,
    });

    store.getState().openComposer({ accountId: paula.id });
    expect(store.getState().composer!.body).toBe('\n\n-- \nPaula\nCorretora');
    store.getState().updateComposer({ accountId: rui.id });
    expect(store.getState().composer!.body).toBe('\n\n-- \nRui');
  });
});
