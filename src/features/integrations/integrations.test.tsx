import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { inspectedFrom } from '@/test/fixtures';
import { useIntegrationsStore } from '@/state/integrations-store';
import { CrmContactCard } from './crm-contact-card';
import { SettingsDialog } from '@/features/settings/settings-dialog';
import { useSettingsStore } from '@/state/settings-store';
import { useAuthStore } from '@/state/auth-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

const buttonByText = (text: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as
    HTMLButtonElement | undefined;

let root: Root;
let el: HTMLDivElement;

beforeEach(() => {
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
});

afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
  for (const i of useIntegrationsStore.getState().integrations)
    await useIntegrationsStore.getState().remove(i.id);
  useIntegrationsStore.setState({ selection: null, propertyTarget: null });
  useSettingsStore.setState({ section: null, showMenu: false });
});

function api(handler: (path: string, body: Record<string, unknown>) => unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (path: string, init: RequestInit) =>
        new Response(JSON.stringify(handler(path, JSON.parse(String(init.body)))), {
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );
}

describe('tela de integrações', () => {
  it('lista o catálogo, testa e salva uma conexão pelo XML dos portais', async () => {
    api(() => ({
      ok: true,
      data: { capabilities: ['properties'], message: '3 imóveis encontrados no XML.' },
    }));
    await act(async () => root.render(<SettingsDialog />));
    await act(async () => useIntegrationsStore.getState().openDialog());

    const text = document.body.textContent ?? '';
    for (const name of [
      'ImobiBrasil',
      'Kenlo Imob',
      'Vista CRM',
      'Jetimob',
      'HubSpot',
      'Pipedrive',
      'RD Station CRM',
      'Bitrix24',
      'API personalizada',
      'Salesforce',
    ]) {
      expect(text).toContain(name);
    }

    await act(async () => buttonByText('Começar pelo XML de imóveis')!.click());
    const feed = document.getElementById('crm-field-feedUrl') as HTMLInputElement;
    expect(buttonByText('Salvar')!.disabled).toBe(true);
    await act(async () => type(feed, 'https://crm.exemplo.com.br/portais.xml'));
    await act(async () => buttonByText('Testar conexão')!.click());
    expect(document.body.textContent).toContain('3 imóveis encontrados no XML.');

    await act(async () => buttonByText('Salvar')!.click());
    await act(async () => {
      await vi.waitFor(() =>
        expect(useIntegrationsStore.getState().integrations).toEqual([
          expect.objectContaining({
            provider: 'feed-xml',
            settings: { feedUrl: 'https://crm.exemplo.com.br/portais.xml' },
          }),
        ]),
      );
    });
    expect(document.body.textContent).toContain('Conectadas');
  });

  it('mostra o erro do teste em português', async () => {
    api(() => ({ ok: false, error: { code: 'AUTH_FAILED', message: 'O Vista recusou a chave da API.' } }));
    await act(async () => root.render(<SettingsDialog />));
    await act(async () => useIntegrationsStore.getState().openDialog({ kind: 'new', provider: 'vista' }));
    await act(async () =>
      type(document.getElementById('crm-field-host') as HTMLInputElement, 'https://x-rest.vistahost.com.br'),
    );
    await act(async () => type(document.getElementById('crm-field-key') as HTMLInputElement, 'k'));
    await act(async () => buttonByText('Testar conexão')!.click());
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'O Vista recusou a chave da API.',
    );
  });
});

describe('ImobiBrasil: token da API', () => {
  it('gera o token com login e senha, mostra, salva cifrado e não guarda a senha', async () => {
    const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE4OTM0NTYwMDB9.assinatura-falsa';
    const calls: { path: string; body: Record<string, unknown> }[] = [];
    api((path, body) => {
      calls.push({ path, body });
      if (path.endsWith('/imobibrasil-token'))
        return { ok: true, data: { token: TOKEN, expiresAt: 1893456000000 } };
      return { ok: true, data: { capabilities: ['properties', 'leads'], message: 'Token da API aceito.' } };
    });
    await act(async () => root.render(<SettingsDialog />));
    await act(async () =>
      useIntegrationsStore.getState().openDialog({ kind: 'new', provider: 'imobibrasil' }),
    );

    // servidor 2 vem marcado (o da documentação); a conta deste cliente é do servidor 1
    const radios = [...document.querySelectorAll('[role="radio"]')] as HTMLButtonElement[];
    expect(radios.map((r) => [r.textContent, r.getAttribute('aria-checked')])).toEqual([
      ['Servidor 1api1.imobibrasil.app/v1/app/', 'false'],
      ['Servidor 2api2.imobibrasil.app/v1/app/', 'true'],
    ]);
    await act(async () => radios[0]!.click());

    await act(async () =>
      type(document.getElementById('imobibrasil-login') as HTMLInputElement, 'admin@imob'),
    );
    await act(async () =>
      type(document.getElementById('imobibrasil-senha') as HTMLInputElement, 'senha-do-crm'),
    );
    await act(async () => buttonByText('Gerar token')!.click());
    await act(async () => {
      await vi.waitFor(() => expect(useIntegrationsStore.getState().integrations).toHaveLength(1));
    });

    // pedido do token, depois teste e salvar com o token novo
    expect(calls[0]).toEqual({
      path: '/api/crm/imobibrasil-token',
      body: { login: 'admin@imob', password: 'senha-do-crm' },
    });
    expect(calls[1]!.body).toMatchObject({
      connection: { settings: { apiServer: '1' }, secrets: { apiToken: TOKEN } },
    });
    // o token aparece inteiro logo depois de gerado, com status e validade
    expect(document.querySelector('[data-testid="imobibrasil-token"]')?.textContent).toBe(TOKEN);
    expect(document.body.textContent).toContain('Ativo');
    expect(document.body.textContent).toContain('Vale até');

    const saved = useIntegrationsStore.getState().integrations[0]!;
    expect(saved.secretKeys).toEqual(['apiToken']);
    expect(saved.settings.apiLogin).toBe('admin@imob');
    expect(saved.settings.apiServer).toBe('1');
    expect(document.body.textContent).toContain('em api1.imobibrasil.app/v1/app/');
    expect(JSON.stringify(saved)).not.toContain('senha-do-crm');
    expect(JSON.stringify(saved)).not.toContain(TOKEN); // cifrado
    expect(await useIntegrationsStore.getState().revealSecret(saved.id, 'apiToken')).toBe(TOKEN);
    expect((document.getElementById('imobibrasil-senha') as HTMLInputElement).value).toBe('');
  });

  const TOKEN2 = 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE4OTM0NTYwMDB9.outro-token';
  async function generate(handler: (path: string, body: Record<string, unknown>) => unknown) {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    api(handler);
    await act(async () => root.render(<SettingsDialog />));
    await act(async () =>
      useIntegrationsStore.getState().openDialog({ kind: 'new', provider: 'imobibrasil' }),
    );
    await act(async () =>
      type(document.getElementById('imobibrasil-login') as HTMLInputElement, 'admin@imob'),
    );
    await act(async () =>
      type(document.getElementById('imobibrasil-senha') as HTMLInputElement, 'senha-do-crm'),
    );
    return confirm;
  }
  const secretOf = (key: string) =>
    useIntegrationsStore.getState().revealSecret(useIntegrationsStore.getState().integrations[0]!.id, key);

  it('token gerado com o teste falhando: salva sem perguntar e avisa, sem dizer que deu errado', async () => {
    const confirm = await generate((path) =>
      path.endsWith('/imobibrasil-token')
        ? { ok: true, data: { token: TOKEN2, expiresAt: null } }
        : { ok: false, error: { code: 'UNAVAILABLE', message: 'O ImobiBrasil não respondeu agora.' } },
    );
    await act(async () => buttonByText('Gerar token')!.click());
    await act(async () => {
      await vi.waitFor(() => expect(useIntegrationsStore.getState().integrations).toHaveLength(1));
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(document.body.textContent).toContain('Token gerado e salvo. O teste feito logo depois não passou');
    expect(await secretOf('apiToken')).toBe(TOKEN2);
  });

  it('“Renovar sozinho” guarda a senha cifrada; o token renovado pelo servidor fica guardado aqui', async () => {
    const calls: Record<string, unknown>[] = [];
    await generate((path, body) => {
      calls.push(body);
      if (path.endsWith('/imobibrasil-token')) return { ok: true, data: { token: TOKEN2, expiresAt: null } };
      if (path.endsWith('/properties'))
        return {
          ok: true,
          data: { properties: [], total: 0 },
          renovado: { apiToken: 'token-renovado', apiTokenExp: '1900000000000' },
        };
      return { ok: true, data: { capabilities: ['properties'], message: 'Token da API aceito.' } };
    });
    await act(async () => (document.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await act(async () => buttonByText('Gerar token')!.click());
    await act(async () => {
      await vi.waitFor(() => expect(useIntegrationsStore.getState().integrations).toHaveLength(1));
    });
    const saved = useIntegrationsStore.getState().integrations[0]!;
    expect(saved.secretKeys).toEqual(['apiPassword', 'apiToken']);
    expect(JSON.stringify(saved)).not.toContain('senha-do-crm');
    expect(document.body.textContent).toContain('Senha do CRM guardada cifrada');

    await act(async () => {
      await useIntegrationsStore.getState().searchProperties({ text: 'apto' });
    });
    await act(async () => {
      await vi.waitFor(async () => expect(await secretOf('apiToken')).toBe('token-renovado'));
    });
    expect(useIntegrationsStore.getState().integrations[0]!.settings.apiTokenExp).toBe('1900000000000');
    expect(await secretOf('apiPassword')).toBe('senha-do-crm');
    // a busca mandou a senha junto, para o servidor poder renovar
    expect(calls.at(-1)).toMatchObject({ connection: { secrets: { apiPassword: 'senha-do-crm' } } });
  });
});

describe('cartão do CRM no e-mail', () => {
  const [email] = inspectedFrom([
    { from: 'João Lima <joao@cliente.com>', subject: 'Apartamento no Centro', text: 'Tem disponível?' },
  ]);

  it('convida a conectar quando não há integração', async () => {
    useIntegrationsStore.setState({ loaded: true });
    await act(async () => root.render(<CrmContactCard email={email!} />));
    expect(el.textContent).toContain('Conectar CRM');
  });

  it('cadastra o remetente como cliente: nome e e-mail do e-mail, tipo de pessoa e telefone opcionais', async () => {
    await useIntegrationsStore.getState().save({
      provider: 'imobibrasil',
      label: 'ImobiBrasil',
      settings: { feedUrl: 'https://x/f.xml' },
      secrets: { apiToken: 'tok' },
    });
    useIntegrationsStore.setState({ loaded: true });
    const sent: Record<string, unknown>[] = [];
    api((path, body) => {
      expect(path).toBe('/api/crm/lead');
      sent.push(body);
      return {
        ok: true,
        data: { message: 'João Lima cadastrado como cliente no ImobiBrasil (código 9001).' },
      };
    });
    await act(async () => root.render(<CrmContactCard email={email!} />));
    await act(async () => buttonByText('Cadastrar remetente como cliente no ImobiBrasil')!.click());

    const nome = document.getElementById('lead-nome') as HTMLInputElement;
    expect(nome.value).toBe('João Lima');
    expect((document.getElementById('lead-email') as HTMLInputElement).value).toBe('joao@cliente.com');
    expect(document.body.textContent).toContain('origem de captação E-mail');
    const juridica = [...document.querySelectorAll('[role="radio"]')].find(
      (b) => b.textContent === 'Pessoa jurídica',
    ) as HTMLButtonElement;
    await act(async () => juridica.click());
    await act(async () =>
      type(document.getElementById('lead-telefone') as HTMLInputElement, '(12) 98888-1111'),
    );
    await act(async () => buttonByText('Cadastrar')!.click());
    await act(async () => {
      await vi.waitFor(() => expect(sent).toHaveLength(1));
    });
    expect(sent[0]!.lead).toEqual({
      name: 'João Lima',
      email: 'joao@cliente.com',
      phone: '(12) 98888-1111',
      personType: 'J',
      message: expect.stringContaining('Assunto: Apartamento no Centro'),
    });
    expect(sent[0]!.connection).toMatchObject({ provider: 'imobibrasil', secrets: { apiToken: 'tok' } });
  });

  it('mostra o cliente encontrado e o atalho de imóvel', async () => {
    await useIntegrationsStore
      .getState()
      .save({ provider: 'hubspot', label: 'HubSpot', settings: {}, secrets: { token: 't' } });
    await useIntegrationsStore
      .getState()
      .save({ provider: 'feed-xml', label: 'Site', settings: { feedUrl: 'https://x/f.xml' } });
    useIntegrationsStore.setState({ loaded: true });
    api((path, body) => {
      expect(path).toBe('/api/crm/contacts');
      expect(body.query).toBe('joao@cliente.com');
      return {
        ok: true,
        data: {
          contacts: [
            {
              id: '51',
              name: 'João Lima',
              emails: ['joao@cliente.com'],
              phones: ['12 98888-1111'],
              company: 'Lima Engenharia',
              url: 'https://app.hubspot.com/x',
            },
          ],
        },
      };
    });
    await act(async () => root.render(<CrmContactCard email={email!} />));
    // A busca espera 400 ms (para não consultar o CRM a cada seta do teclado).
    for (let i = 0; i < 30 && !el.textContent?.includes('João Lima'); i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 100));
      });
    }
    expect(el.textContent).toContain('João Lima');
    expect(el.textContent).toContain('Lima Engenharia');
    expect(el.textContent).toContain('12 98888-1111');
    expect(el.querySelector('a[href="https://app.hubspot.com/x"]')).not.toBeNull();
    expect(el.textContent).toContain('Buscar imóvel');
  });
});

describe('CRM da empresa (INT-05)', () => {
  const user = (cargo: 'admin' | 'corretor') => ({
    id: 'u1',
    nome: 'Pessoa',
    usuario: 'pessoa',
    email: null,
    cargo,
    empresa: 'Exemplo',
    segundoFator: false,
    trocarSenha: false,
  });
  const STORED = {
    id: '11111111-1111-4111-8111-111111111111',
    provider: 'custom',
    label: 'CRM da matriz',
    settings: { contactsUrl: 'https://crm.example/c?q={q}' },
    secretKeys: ['headerValue'],
    createdAt: 1,
    updatedAt: 1,
  };
  afterEach(() => useAuthStore.setState({ mode: 'carregando', user: null }));

  it('administrador: o que estava no navegador sobe para a empresa (com as chaves) e sai daqui', async () => {
    const calls: { path: string; body: Record<string, unknown> }[] = [];
    api((path, body) => {
      calls.push({ path, body });
      if (path === '/api/auth/integracao-crm-salvar') return { ok: true, data: { ...STORED, id: 'novo' } };
      if (path === '/api/auth/integracoes-crm') return { ok: true, data: [STORED] };
      return { ok: true, data: {} };
    });
    await useIntegrationsStore.getState().save({
      provider: 'custom',
      label: 'Local',
      settings: { contactsUrl: 'https://crm.example/c?q={q}' },
      secrets: { headerValue: 'Bearer local-123' },
    });
    useAuthStore.setState({ mode: 'login', user: user('admin') });
    await act(async () => useIntegrationsStore.getState().load());

    const up = calls.find((c) => c.path === '/api/auth/integracao-crm-salvar')!;
    expect(up.body).toMatchObject({ provider: 'custom', secrets: { headerValue: 'Bearer local-123' } });
    const list = useIntegrationsStore.getState().integrations;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: STORED.id, company: true });
    // Ao usar, vai só o id: as chaves ficam no servidor.
    calls.length = 0;
    await useIntegrationsStore.getState().searchContacts('maria');
    expect(calls[0]!.body).toEqual({
      connection: { provider: 'custom', settings: {}, secrets: {}, integracaoServidor: STORED.id },
      query: 'maria',
    });
    useIntegrationsStore.setState({ integrations: [] });
  });

  it('corretor usa o CRM da empresa sem ver chave e ainda conecta um só para ele, neste navegador', async () => {
    const calls: string[] = [];
    api((path) => {
      calls.push(path);
      return path === '/api/auth/integracoes-crm' ? { ok: true, data: [STORED] } : { ok: true, data: {} };
    });
    useAuthStore.setState({ mode: 'login', user: user('corretor') });
    await act(async () => useIntegrationsStore.getState().load());
    await act(async () => root.render(<SettingsDialog />));
    await act(async () => useIntegrationsStore.getState().openDialog({ kind: 'edit', id: STORED.id }));
    const text = document.body.textContent ?? '';
    expect(text).toContain('Configurado pelo administrador ou gestor para a empresa toda');
    expect(document.getElementById('crm-field-headerValue')).toBeNull();
    expect(buttonByText('Salvar')).toBeUndefined();
    // Como na 0.19: dá para conectar um CRM pessoal, que fica só neste navegador.
    expect(document.querySelector('input[aria-label="Procurar CRM"]')).not.toBeNull();
    const own = await useIntegrationsStore.getState().save({
      provider: 'feed-xml',
      label: 'Meu XML',
      settings: { feedUrl: 'https://crm.exemplo.com.br/portais.xml' },
    });
    expect(own.company).toBeFalsy();
    expect(calls).not.toContain('/api/auth/integracao-crm-salvar');
    expect(useIntegrationsStore.getState().integrations.map((i) => i.label)).toEqual([
      'CRM da matriz',
      'Meu XML',
    ]);
    await useIntegrationsStore.getState().remove(own.id);
    useIntegrationsStore.setState({ integrations: [] });
  });

  it('gestor também cuida do CRM da empresa; uma integração que não sobe fica funcionando aqui', async () => {
    let first = true;
    api((path) => {
      if (path === '/api/auth/integracao-crm-salvar') {
        if (first) {
          first = false;
          return { ok: false, error: { code: 'INVALIDO', message: 'falhou' } };
        }
        return { ok: true, data: { ...STORED, id: 'subiu' } };
      }
      if (path === '/api/auth/integracoes-crm') return { ok: true, data: [] };
      return { ok: true, data: {} };
    });
    await useIntegrationsStore
      .getState()
      .save({ provider: 'feed-xml', label: 'A', settings: { feedUrl: 'https://a.example/x.xml' } });
    await useIntegrationsStore
      .getState()
      .save({ provider: 'feed-xml', label: 'B', settings: { feedUrl: 'https://b.example/x.xml' } });
    useAuthStore.setState({ mode: 'login', user: user('gestor' as 'admin') });
    await act(async () => useIntegrationsStore.getState().load());
    const labels = useIntegrationsStore.getState().integrations.map((i) => i.label);
    expect(labels).toHaveLength(1); // uma subiu (a lista da empresa veio vazia neste teste), a outra ficou
    for (const i of useIntegrationsStore.getState().integrations)
      await useIntegrationsStore.getState().remove(i.id);
    useIntegrationsStore.setState({ integrations: [] });
  });

  it('administrador gera o token do ImobiBrasil: ele aparece na tela e vai cifrado para a empresa', async () => {
    const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJhLWRvLXRva2Vu';
    const saves: Record<string, unknown>[] = [];
    api((path, body) => {
      if (path === '/api/crm/imobibrasil-token') return { ok: true, data: { token: TOKEN, expiresAt: null } };
      if (path === '/api/crm/test')
        return { ok: true, data: { capabilities: ['properties'], message: 'Token aceito.' } };
      if (path === '/api/auth/integracao-crm-salvar') {
        saves.push(body);
        return {
          ok: true,
          data: {
            ...STORED,
            id: 'imob-1',
            provider: 'imobibrasil',
            label: 'ImobiBrasil',
            settings: { apiServer: '2' },
            secretKeys: ['apiToken'],
          },
        };
      }
      if (path === '/api/auth/integracoes-crm') return { ok: true, data: [] };
      return { ok: true, data: {} };
    });
    useAuthStore.setState({ mode: 'login', user: user('admin') });
    await act(async () => useIntegrationsStore.getState().load());
    await act(async () => root.render(<SettingsDialog />));
    await act(async () =>
      useIntegrationsStore.getState().openDialog({ kind: 'new', provider: 'imobibrasil' }),
    );
    await act(async () =>
      type(document.getElementById('imobibrasil-login') as HTMLInputElement, 'admin@imob'),
    );
    await act(async () =>
      type(document.getElementById('imobibrasil-senha') as HTMLInputElement, 'senha-do-crm'),
    );
    await act(async () => buttonByText('Gerar token')!.click());
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(document.querySelector('[data-testid="imobibrasil-token"]')?.textContent).toBe(TOKEN);
    expect(saves[0]).toMatchObject({ provider: 'imobibrasil', secrets: { apiToken: TOKEN } });
    expect(useIntegrationsStore.getState().integrations[0]).toMatchObject({ id: 'imob-1', company: true });
    useIntegrationsStore.setState({ integrations: [] });
  });
});
