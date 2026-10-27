/**
 * Sprint 8 no navegador: caixa da equipe (PRD-02), notas e menções (PRD-03), tema da empresa
 * (PLT-16) e política do cofre (SEC-10).
 */
import { createHash } from 'node:crypto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { inspectedFrom } from '@/test/fixtures';
import { sha256Hex } from '@/lib/sha256';
import { conversationKeyOf, draftConversationKey, emailConversationKey } from '@/services/team/conversation';
import { MessagesView } from '@/features/messages/messages-view';
import { ComposeDialog } from '@/features/compose/compose-dialog';
import { useAccountsStore } from '@/state/accounts-store';
import { selectActiveTheme, useAppearanceStore, APPEARANCE_CSS_KEY } from '@/state/appearance-store';
import { useAuthStore } from '@/state/auth-store';
import { applyPolicyLimits, browserLabel } from '@/state/company-store';
import { useFoldersStore } from '@/state/folders-store';
import { useLayoutStore } from '@/state/layout-store';
import { useSecurityStore } from '@/state/security-store';
import { useTeamStore } from '@/state/team-store';
import { useViewStore } from '@/state/view-store';
import type { ConversationState, Person } from '@/shared/team-api';
import type { AuthUser } from '@/services/auth/auth-api';
import type { Folder, MailAccount } from '@/storage';
import { DEFAULT_THEME } from '@/themes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RUI: Person = { id: 'u-rui', nome: 'Rui Corretor', usuario: 'rui' };
const ANA: Person = { id: 'u-ana', nome: 'Ana Souza', usuario: 'ana' };
const ME: AuthUser = {
  id: RUI.id,
  nome: RUI.nome,
  usuario: RUI.usuario,
  email: null,
  cargo: 'corretor',
  empresa: 'Exemplo',
  segundoFator: false,
  trocarSenha: false,
  permissoes: ['email.ler', 'email.enviar', 'email.organizar', 'conversas.atender'],
};
const CAIXA = 'caixa-1';

const account: MailAccount = {
  id: 'acc-shared',
  label: 'Contato',
  displayName: 'Exemplo Imóveis',
  email: 'contato@exemplo.test',
  imap: { host: 'imap.exemplo.test', port: 993, secure: true, user: 'contato' },
  smtp: { host: 'smtp.exemplo.test', port: 465, secure: true, user: 'contato' },
  allowInvalidCertificate: false,
  sharedId: CAIXA,
  createdAt: 1,
  updatedAt: 1,
};
const folder: Folder = {
  id: 'f-inbox',
  title: 'Entrada',
  createdAt: 1,
  updatedAt: 1,
  messageCount: 3,
  levelCounts: {},
  pinned: false,
  source: {
    kind: 'imap',
    accountId: account.id,
    path: 'INBOX',
    specialUse: 'inbox',
    uidValidity: '1',
    lastSyncAt: 1,
    serverTotal: 3,
    serverUnseen: 0,
  },
};

const emails = inspectedFrom([
  {
    from: 'Maria <maria@cliente.test>',
    subject: 'Apartamento no centro',
    text: 'Oi',
    headers: { 'Message-ID': '<a1@cliente.test>' },
  },
  {
    from: 'João <joao@cliente.test>',
    subject: 'Casa com quintal',
    text: 'Oi',
    headers: { 'Message-ID': '<b1@cliente.test>' },
  },
  {
    from: 'Paula <paula@cliente.test>',
    subject: 'Visita',
    text: 'Oi',
    date: 'Sat, 17 Oct 2026 10:00:00 -0300',
    headers: { 'Message-ID': '<c1@cliente.test>' },
  },
]);
const key = (i: number) => emailConversationKey(emails[i]!)!;

function state(chave: string, patch: Partial<ConversationState>): ConversationState {
  return {
    chave,
    status: 'novo',
    statusEm: null,
    statusPor: null,
    responsavel: null,
    ultimaResposta: null,
    respondendo: null,
    notas: 0,
    mencoesNaoLidas: 0,
    atualizadoEm: 1,
    ...patch,
  };
}

let root: Root;
let el: HTMLDivElement;
let calls: { path: string; body: Record<string, unknown> }[];
let replies: Record<string, unknown>;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: true,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  }));
  calls = [];
  replies = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
      calls.push({ path, body });
      const op = path.split('/').pop()!;
      const data = op in replies ? replies[op] : op === 'notas' ? [] : {};
      return new Response(JSON.stringify({ ok: true, data }), { status: 200 });
    }),
  );
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  useAuthStore.setState({ mode: 'login', user: ME });
  useLayoutStore.setState({ grouped: false });
  useViewStore.setState({ selectedEmailId: null, query: '', levelFilter: 'all' });
  useAccountsStore.setState({ accounts: [account], composer: null });
  useFoldersStore.setState({ folders: [folder], activeFolderId: folder.id });
  useTeamStore.setState({
    filter: 'abertas',
    inboxes: [
      {
        id: CAIXA,
        rotulo: 'Contato',
        nomeExibicao: '',
        email: account.email,
        imap: account.imap,
        smtp: account.smtp,
        allowInvalidCertificate: false,
        signature: null,
        membros: [ANA, RUI],
        participo: true,
        atualizadoEm: 1,
      },
    ],
    conversations: {
      [CAIXA]: {
        [key(0)]: state(key(0), { status: 'resolvido', statusEm: Date.parse('2026-10-20T00:00:00Z') }),
        [key(1)]: state(key(1), { status: 'andamento', responsavel: RUI, notas: 2, mencoesNaoLidas: 1 }),
        [key(2)]: state(key(2), { respondendo: ANA }),
      },
    },
    notes: {},
    mentions: [],
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
  useAuthStore.setState({ mode: 'carregando', user: null });
  useAccountsStore.setState({ accounts: [], composer: null });
  useTeamStore.getState().reset();
});

const text = () => document.body.textContent ?? '';
const listed = () =>
  [...document.querySelectorAll<HTMLElement>('[data-email-id]')].map((b) => b.dataset.emailId);
const buttonByText = (t: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement;

describe('chave da conversa no navegador', () => {
  it('SHA-256 síncrono confere com o do Node; resposta cai na mesma conversa', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe(createHash('sha256').update('').digest('hex'));
    const long = 'ç'.repeat(200) + '<x@y>';
    expect(sha256Hex(long)).toBe(createHash('sha256').update(long).digest('hex'));
    expect(key(0)).toBe(createHash('sha256').update('a1@cliente.test').digest('hex'));
    expect(draftConversationKey({ inReplyTo: '<A1@cliente.test>', references: ['<a1@cliente.test>'] })).toBe(
      key(0),
    );
    expect(conversationKeyOf([emails[0]!])).toBe(key(0));
  });
});

describe('caixa da equipe na lista (PRD-02)', () => {
  it('mostra status e responsável; filtra abertas, minhas e sem responsável', async () => {
    await act(async () => root.render(<MessagesView emails={emails} />));
    // "Abertas": a resolvida some.
    expect(listed().sort()).toEqual(['1', '2']);
    expect(text()).toContain('Comigo');
    expect(text()).toContain('Ana respondendo');
    expect(document.querySelector('[aria-label="1 menção(ões) a você"]')).not.toBeNull();

    const filter = (label: RegExp) =>
      [...document.querySelectorAll('[aria-label="Filtrar conversas da equipe"] button')].find((b) =>
        label.test(b.textContent ?? ''),
      ) as HTMLButtonElement;
    await act(async () => filter(/^Minhas/).click());
    expect(listed()).toEqual(['1']);
    await act(async () => filter(/^Sem responsável/).click());
    expect(listed()).toEqual(['2']);
    await act(async () => filter(/^Todas/).click());
    expect(listed().sort()).toEqual(['0', '1', '2']);
    expect(filter(/^Todas/).textContent).toContain('3');
  });

  it('resolvida em que o cliente escreveu de novo volta como "Reaberta"', async () => {
    useTeamStore.setState((s) => ({
      conversations: {
        [CAIXA]: {
          ...s.conversations[CAIXA],
          [key(2)]: state(key(2), { status: 'resolvido', statusEm: Date.parse('2026-10-16T00:00:00Z') }),
        },
      },
    }));
    await act(async () => root.render(<MessagesView emails={emails} />));
    expect(listed()).toContain('2');
    expect(text()).toContain('Reaberta');
  });

  it('painel da conversa: assumir, mudar status e nota com @menção', async () => {
    replies.conversa = state(key(2), { status: 'andamento', responsavel: RUI });
    replies['nota-criar'] = {
      id: 'n1',
      autor: RUI,
      texto: '@ana liga pra ela?',
      mencoes: [ANA],
      criadoEm: Date.now(),
      minha: true,
    };
    await act(async () => root.render(<MessagesView emails={emails} />));
    await act(async () => useViewStore.getState().selectEmail('2'));
    const panel = document.querySelector('[data-testid="team-panel"]')!;
    expect(panel.textContent).toContain('Ana Souza está respondendo esta conversa agora');
    expect(calls.some((c) => c.path === '/api/auth/notas' && c.body.chave === key(2))).toBe(true);

    await act(async () => buttonByText('Assumir').click());
    expect(calls.find((c) => c.path === '/api/auth/conversa')!.body).toEqual({
      caixa: CAIXA,
      chave: key(2),
      responsavelId: RUI.id,
      status: 'andamento',
    });

    const box = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Nova nota interna"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(box, '@a');
      box.setSelectionRange(2, 2);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const suggestion = document.querySelector('[aria-label="Mencionar colega"] button') as HTMLButtonElement;
    expect(suggestion.textContent).toContain('Ana Souza');
    await act(async () => suggestion.click());
    expect(box.value).toBe('@ana ');
    await act(async () => {
      setter.call(box, '@ana liga pra ela?');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => buttonByText('Salvar nota').click());
    expect(calls.find((c) => c.path === '/api/auth/nota-criar')!.body).toEqual({
      caixa: CAIXA,
      chave: key(2),
      texto: '@ana liga pra ela?',
    });
    expect(panel.textContent).toContain('@ana liga pra ela?');
  });
});

describe('resposta em duplicidade (PRD-02)', () => {
  it('avisa quem está respondendo e pergunta antes de mandar se alguém respondeu depois', async () => {
    replies['conversa-respondendo'] = state(key(0), { respondendo: ANA });
    await act(async () => root.render(<ComposeDialog />));
    await act(async () =>
      useAccountsStore.getState().openComposer({
        mode: 'reply',
        accountId: account.id,
        to: 'maria@cliente.test',
        subject: 'Re: Apartamento',
        body: 'Olá',
        inReplyTo: '<a1@cliente.test>',
        references: ['<a1@cliente.test>'],
      }),
    );
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(calls.find((c) => c.path === '/api/auth/conversa-respondendo')!.body).toEqual({
      caixa: CAIXA,
      chave: key(0),
      ativo: true,
    });
    expect(document.querySelector('[data-testid="reply-presence"]')?.textContent).toContain(
      'Ana Souza também está com esta conversa aberta',
    );

    // Ana mandou a resposta enquanto Rui escrevia.
    replies.conversas = [state(key(0), { ultimaResposta: { por: ANA, em: Date.now() + 1000 } })];
    const send = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Enviar'))!;
    await act(async () => send.click());
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(text()).toContain('Ana Souza já respondeu esta conversa');
    expect(calls.some((c) => c.path === '/api/mail/send')).toBe(false);

    // Fechar a resposta avisa o servidor que parou de responder.
    await act(async () => useAccountsStore.getState().closeComposer());
    expect(calls.filter((c) => c.path === '/api/auth/conversa-respondendo').at(-1)!.body).toMatchObject({
      ativo: false,
    });
  });
});

describe('avisos em tempo real da equipe', () => {
  it('menção: busca as menções pendentes e atualiza a conversa', async () => {
    vi.useFakeTimers();
    replies.mencoes = [{ notaId: 'n', caixa: CAIXA, chave: key(1), autor: ANA, trecho: 'oi', criadoEm: 1 }];
    replies.conversas = [state(key(1), { mencoesNaoLidas: 2 })];
    useTeamStore.getState().onEvent({ tipo: 'mencao', caixa: CAIXA, chave: key(1), autor: 'Ana Souza' });
    await vi.advanceTimersByTimeAsync(300);
    vi.useRealTimers();
    expect(useTeamStore.getState().mentions).toHaveLength(1);
    expect(useTeamStore.getState().stateOf(CAIXA, key(1))?.mencoesNaoLidas).toBe(2);
  });
});

describe('tema da empresa (PLT-16) e política do cofre (SEC-10)', () => {
  it('o tema da empresa vale no lugar do escolhido aqui e vai para a primeira pintura', () => {
    const company = {
      ...DEFAULT_THEME,
      id: 'empresa',
      name: 'Exemplo',
      colors: { light: { primary: '#123456' }, dark: {} },
    };
    useAppearanceStore.getState().setCompanyTheme(company);
    expect(selectActiveTheme(useAppearanceStore.getState()).id).toBe('empresa');
    expect(localStorage.getItem(APPEARANCE_CSS_KEY)).toContain('#123456');
    useAppearanceStore.getState().setCompanyTheme(null);
    expect(selectActiveTheme(useAppearanceStore.getState()).id).not.toBe('empresa');
  });

  it('bloqueio automático acima do máximo (ou "nunca") baixa para o máximo da empresa', () => {
    useSecurityStore.getState().setAutoLock(0);
    applyPolicyLimits({ exigirCofre: true, bloqueioMaxMin: 30, atualizadoEm: 1 });
    expect(useSecurityStore.getState().autoLockMinutes).toBe(30);
    useSecurityStore.getState().setAutoLock(5);
    applyPolicyLimits({ exigirCofre: true, bloqueioMaxMin: 30, atualizadoEm: 1 });
    expect(useSecurityStore.getState().autoLockMinutes).toBe(5);
  });

  it('o relatório leva só o nome do navegador e do sistema', () => {
    expect(
      browserLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36'),
    ).toBe('Chrome no Windows');
    expect(browserLabel('Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0')).toBe(
      'Firefox no Linux',
    );
  });
});
