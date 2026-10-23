import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { inspectedFrom } from '@/test/fixtures';
import { useIntegrationsStore } from '@/state/integrations-store';
import { CrmContactCard } from './crm-contact-card';
import { SettingsDialog } from '@/features/settings/settings-dialog';
import { useSettingsStore } from '@/state/settings-store';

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
