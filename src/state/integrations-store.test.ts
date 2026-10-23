import { IndexedDbFolderRepository } from '@/storage';
import { canSendLead, createIntegrationsStore } from './integrations-store';

let n = 0;
const makeStore = () => {
  const repo = new IndexedDbFolderRepository(`integracoes-${++n}`);
  return { repo, store: createIntegrationsStore(repo) };
};

type Sent = {
  url: string;
  body: {
    connection: { provider: string; settings: Record<string, string>; secrets: Record<string, string> };
    query?: unknown;
  };
};

function mockApi(handler: (sent: Sent) => unknown) {
  const sent: Sent[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const s = { url, body: JSON.parse(String(init.body)) } as Sent;
      sent.push(s);
      const result = handler(s);
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

describe('integrações (armazenamento e busca)', () => {
  it('guarda as chaves cifradas e só envia na hora da busca', async () => {
    const { repo, store } = makeStore();
    const saved = await store.getState().save({
      provider: 'vista',
      label: 'Vista Matriz',
      settings: { host: 'https://exemplo-rest.vistahost.com.br ' },
      secrets: { key: 'chave-super-secreta' },
    });
    expect(saved.secretKeys).toEqual(['key']);
    expect(saved.settings.host).toBe('https://exemplo-rest.vistahost.com.br');
    expect(JSON.stringify(saved)).not.toContain('chave-super-secreta');
    expect(await repo.readIntegrationSecrets(saved)).toEqual({ key: 'chave-super-secreta' });

    // Editar sem digitar a chave mantém a salva; apagar remove.
    const edited = await store
      .getState()
      .save(
        { provider: 'vista', label: 'Vista', settings: { host: 'https://b' }, secrets: { key: '' } },
        saved.id,
      );
    expect(await repo.readIntegrationSecrets(edited)).toEqual({ key: 'chave-super-secreta' });
    const cleared = await store
      .getState()
      .save(
        { provider: 'vista', label: 'Vista', settings: { host: 'https://b' }, clearSecrets: ['key'] },
        saved.id,
      );
    expect(cleared.secret).toBeNull();
    expect(store.getState().integrations).toHaveLength(1);
  });

  it('o teste usa a chave salva quando o campo fica vazio', async () => {
    const { store } = makeStore();
    const saved = await store
      .getState()
      .save({ provider: 'hubspot', label: 'HubSpot', settings: {}, secrets: { token: 'tok' } });
    const sent = mockApi(() => ({
      ok: true,
      data: { capabilities: ['contacts'], message: 'Conectado ao HubSpot.' },
    }));
    const r = await store
      .getState()
      .test({ provider: 'hubspot', label: 'HubSpot', settings: {}, secrets: { token: '' } }, saved.id);
    expect(r.message).toBe('Conectado ao HubSpot.');
    expect(sent[0]!.url).toBe('/api/crm/test');
    expect(sent[0]!.body.connection.secrets).toEqual({ token: 'tok' });
  });

  it('busca o remetente em todos os CRMs com clientes e junta os erros sem travar', async () => {
    const { store } = makeStore();
    await store
      .getState()
      .save({ provider: 'hubspot', label: 'HubSpot', settings: {}, secrets: { token: 'a' } });
    await store.getState().save({
      provider: 'pipedrive',
      label: 'Pipedrive',
      settings: { domain: 'x' },
      secrets: { token: 'b' },
    });
    await store
      .getState()
      .save({ provider: 'feed-xml', label: 'XML', settings: { feedUrl: 'https://x/f.xml' } });
    mockApi((s) =>
      s.body.connection.provider === 'hubspot'
        ? { ok: true, data: { contacts: [{ id: '1', name: 'João', emails: ['joao@c.com'], phones: [] }] } }
        : { ok: false, error: { code: 'AUTH_FAILED', message: 'O Pipedrive recusou a chave de acesso.' } },
    );
    const r = await store.getState().searchContacts('joao@c.com');
    expect(r.searched.map((i) => i.label)).toEqual(['HubSpot', 'Pipedrive']);
    expect(r.matches.map((m) => m.contact.name)).toEqual(['João']);
    expect(r.errors).toEqual([
      expect.objectContaining({ message: 'O Pipedrive recusou a chave de acesso.' }),
    ]);
  });

  it('busca imóveis só nas fontes de imóveis e soma os totais', async () => {
    const { store } = makeStore();
    await store
      .getState()
      .save({ provider: 'feed-xml', label: 'XML', settings: { feedUrl: 'https://x/f.xml' } });
    await store
      .getState()
      .save({ provider: 'hubspot', label: 'HubSpot', settings: {}, secrets: { token: 'a' } });
    const sent = mockApi(() => ({
      ok: true,
      data: { properties: [{ id: '1', code: '1', title: 'Casa' }], total: 7 },
    }));
    const r = await store.getState().searchProperties({ text: 'centro' });
    expect(sent).toHaveLength(1);
    expect(r.total).toBe(7);
    expect(r.hits[0]!.integration.label).toBe('XML');
  });

  it('só oferece “cadastrar cliente” com o token da API ou com token, site e origem da API de leads', async () => {
    const { store } = makeStore();
    const partial = await store.getState().save({
      provider: 'imobibrasil',
      label: 'ImobiBrasil',
      settings: { feedUrl: 'https://x/f.xml' },
      secrets: { leadToken: 't' },
    });
    expect(canSendLead(partial)).toBe(false);
    const full = await store.getState().save(
      {
        provider: 'imobibrasil',
        label: 'ImobiBrasil',
        settings: { feedUrl: 'https://x/f.xml', leadWebsite: 'www.x.com.br', leadOrigem: 'inspetor' },
      },
      partial.id,
    );
    expect(canSendLead(full)).toBe(true);
    // ImobiBrasil com o token da API cadastra cliente sem a API de leads
    const api = await store
      .getState()
      .save({ provider: 'imobibrasil', label: 'API', settings: {}, secrets: { apiToken: 'tok' } });
    expect(canSendLead(api)).toBe(true);
  });
});
