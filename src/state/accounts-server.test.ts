import { connectionFor } from '@/services/mail/connection';
import type { AuthUser } from '@/services/auth/auth-api';
import { IndexedDbFolderRepository } from '@/storage/indexeddb-repository';
import { createAccountsStore } from './accounts-store';
import { useAuthStore } from './auth-store';

const USER: AuthUser = {
  id: 'u1',
  nome: 'Rui',
  usuario: 'rui',
  email: null,
  cargo: 'corretor',
  empresa: 'Exemplo',
  segundoFator: false,
  trocarSenha: false,
};

const base = {
  label: 'Contato',
  displayName: 'Rui',
  email: 'contato@exemplo.com.br',
  password: 'senha-do-email',
  protocol: 'imap' as const,
  imap: { host: 'imap.exemplo.com.br', port: 993, secure: true, user: 'contato' },
  smtp: { host: 'smtp.exemplo.com.br', port: 465, secure: true, user: 'contato' },
  allowInvalidCertificate: false,
};

let calls: { path: string; body: Record<string, unknown> }[];
let stored: Record<string, unknown>[];
let caixas: Record<string, unknown>[];

beforeEach(() => {
  calls = [];
  stored = [];
  caixas = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
      calls.push({ path, body });
      const data =
        path === '/api/auth/conta-email-salvar'
          ? { id: `srv-${calls.length}` }
          : path === '/api/auth/contas-email'
            ? stored
            : path === '/api/auth/caixas'
              ? caixas
              : path === '/api/auth/conversas' || path === '/api/auth/mencoes'
                ? []
                : { mailboxes: [], imap: true, smtp: true };
      return new Response(JSON.stringify({ ok: true, data }), { status: 200 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  useAuthStore.setState({ mode: 'carregando', user: null });
});

describe('senhas de e-mail no servidor (PLT-08)', () => {
  it('com login da equipe, a senha vai para o servidor e o navegador guarda só o id', async () => {
    useAuthStore.setState({ mode: 'login', user: USER });
    const repo = new IndexedDbFolderRepository(`srv-${Math.random()}`, { kdfIterations: 1000 });
    const store = createAccountsStore(repo, repo);
    const account = await store.getState().saveAccount(base);

    expect(calls[0]!.path).toBe('/api/mail/verify');
    expect(calls[0]!.body.account).toMatchObject({ password: 'senha-do-email' });
    expect(calls[1]!.path).toBe('/api/auth/conta-email-salvar');
    expect(calls[1]!.body).toMatchObject({ rotulo: 'Contato', password: 'senha-do-email' });

    const local = (await repo.getAccount(account.id))!;
    expect(local.serverId).toBe('srv-2');
    expect(local.secret).toBeUndefined();
    expect(JSON.stringify(local)).not.toContain('senha-do-email');
    expect(await connectionFor(local)).toEqual({ contaServidor: 'srv-2' });
  });

  it('leva para o servidor a senha que estava no navegador e traz contas de outro aparelho', async () => {
    const repo = new IndexedDbFolderRepository(`srv-${Math.random()}`, { kdfIterations: 1000 });
    const store = createAccountsStore(repo, repo);
    useAuthStore.setState({ mode: 'codigo', user: null });
    const old = await store.getState().saveAccount(base); // antes do login: senha no navegador
    expect((await repo.getAccount(old.id))!.secret).toBeDefined();

    stored = [
      {
        id: 'srv-outro',
        rotulo: 'Vendas',
        nomeExibicao: 'Rui',
        email: 'vendas@exemplo.com.br',
        protocol: 'imap',
        imap: base.imap,
        smtp: base.smtp,
        allowInvalidCertificate: false,
        signature: null,
        atualizadoEm: 1,
      },
    ];
    calls = [];
    useAuthStore.setState({ mode: 'login', user: USER });
    await store.getState().loadAccounts();

    const upload = calls.find((c) => c.path === '/api/auth/conta-email-salvar')!;
    expect(upload.body).toMatchObject({ email: 'contato@exemplo.com.br', password: 'senha-do-email' });
    const accounts = await repo.listAccounts();
    expect(accounts.map((a) => [a.email, !!a.serverId, !!a.secret])).toEqual([
      ['contato@exemplo.com.br', true, false],
      ['vendas@exemplo.com.br', true, false],
    ]);
    expect(store.getState().accounts).toHaveLength(2);
  });

  it('conta que sumiu do servidor não é apagada sozinha: as mensagens daqui ficam', async () => {
    useAuthStore.setState({ mode: 'login', user: USER });
    const repo = new IndexedDbFolderRepository(`srv-${Math.random()}`, { kdfIterations: 1000 });
    const store = createAccountsStore(repo, repo);
    const account = await store.getState().saveAccount(base);
    expect(await repo.getAccount(account.id)).toBeDefined();
    stored = []; // o servidor não tem mais a conta
    await store.getState().loadAccounts();
    expect(await repo.getAccount(account.id)).toBeDefined();
    expect(store.getState().accounts).toHaveLength(1);
  });

  it('caixa da equipe (PRD-02): entra na barra lateral sem senha e sai quando a pessoa sai dela', async () => {
    useAuthStore.setState({ mode: 'login', user: USER });
    const repo = new IndexedDbFolderRepository(`srv-${Math.random()}`, { kdfIterations: 1000 });
    const store = createAccountsStore(repo, repo);
    const inbox = {
      id: 'caixa-1',
      rotulo: 'Contato',
      nomeExibicao: 'Exemplo Imóveis',
      email: 'contato@exemplo.com.br',
      imap: base.imap,
      smtp: base.smtp,
      allowInvalidCertificate: false,
      signature: null,
      membros: [],
      participo: true,
      atualizadoEm: 1,
    };
    caixas = [inbox, { ...inbox, id: 'caixa-2', email: 'vendas@exemplo.com.br', participo: false }];
    await store.getState().loadAccounts();
    const local = store.getState().accounts;
    expect(local.map((a) => [a.email, a.sharedId, !!a.secret])).toEqual([
      ['contato@exemplo.com.br', 'caixa-1', false],
    ]);
    expect(await connectionFor(local[0]!)).toEqual({ caixaServidor: 'caixa-1' });

    caixas = [];
    await store.getState().syncSharedInboxes();
    expect(store.getState().accounts).toEqual([]);
    expect(await repo.listAccounts()).toEqual([]);
  });

  it('auditor não abre a janela de escrever', () => {
    useAuthStore.setState({ mode: 'login', user: { ...USER, cargo: 'auditor' } });
    const repo = new IndexedDbFolderRepository(`srv-${Math.random()}`, { kdfIterations: 1000 });
    const store = createAccountsStore(repo, repo);
    store.getState().openComposer();
    expect(store.getState().composer).toBeNull();
  });
});
