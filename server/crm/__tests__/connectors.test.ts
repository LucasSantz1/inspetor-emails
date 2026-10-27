import type { CrmConnection } from '../../../src/shared/crm-api.js';
import type { ServerConfig } from '../../mail/config.js';
import { overrideEndpoints } from '../endpoints.js';
import { handleCrmRequest } from '../handlers.js';
import { createHttpClient } from '../http.js';
import { clearFeedCache } from '../providers/feed.js';
import { IMOB_TOKEN, IMOB_TOKEN_S1, imobFlaky, imobQuota, startFakeCrm } from './fake-crm-server.js';
import {
  clearImobibrasilCache,
  personBody,
  resetImobibrasilCounters,
  tokenFromLogin,
} from '../providers/imobibrasil.js';

const config: ServerConfig = {
  accessCode: 'codigo-de-teste-123',
  requireAccessCode: true,
  allowedHosts: [],
  allowPrivateHosts: true,
  crmAllowedHosts: [],
};

let fake: Awaited<ReturnType<typeof startFakeCrm>>;
let restore: () => void;

beforeAll(async () => {
  fake = await startFakeCrm();
  restore = overrideEndpoints({
    hubspot: `${fake.base}/hubspot`,
    pipedrive: `${fake.base}/pipedrive`,
    rdstation: `${fake.base}/rd`,
    jetimob: `${fake.base}/jetimob`,
    imobibrasilLeads: `${fake.base}/leads`,
    imobibrasilLogin: `${fake.base}/imob1/v1/app/account/login`,
    imobibrasilApi1: `${fake.base}/imobapi1/v1/app/`,
    imobibrasilApi2: `${fake.base}/imob2/v1/app/`,
  });
});
afterAll(async () => {
  restore();
  await fake.close();
});
beforeEach(() => {
  fake.requests.length = 0;
  clearFeedCache();
});

const call = (op: string, body: unknown, code = config.accessCode!) =>
  handleCrmRequest(op, 'POST', body, code, config);

async function ok<T = Record<string, unknown>>(op: string, body: unknown): Promise<T> {
  const r = await call(op, body);
  if (!r.body.ok) throw new Error(`${r.body.error.code}: ${r.body.error.message}`);
  return r.body.data as T;
}

const conn = (
  provider: string,
  settings: Record<string, string> = {},
  secrets: Record<string, string> = {},
): CrmConnection => ({
  provider,
  settings,
  secrets,
});

describe('regras gerais', () => {
  it('exige o código de acesso da equipe', async () => {
    const r = await call(
      'test',
      { connection: conn('feed-xml', { feedUrl: `${fake.base}/feed/vrsync.xml` }) },
      'errado',
    );
    expect(r.status).toBe(401);
    expect(fake.requests).toHaveLength(0);
  });

  it('recusa integração planejada, desconhecida ou com campo obrigatório vazio', async () => {
    expect((await call('test', { connection: conn('salesforce') })).body).toMatchObject({
      ok: false,
      error: { code: 'NOT_SUPPORTED' },
    });
    expect((await call('test', { connection: conn('nao-existe') })).body).toMatchObject({
      ok: false,
      error: { code: 'NOT_SUPPORTED' },
    });
    expect((await call('test', { connection: conn('vista', { host: 'x' }) })).body).toMatchObject({
      ok: false,
      error: { code: 'BAD_REQUEST', message: 'Preencha “Chave da API”.' },
    });
  });

  it('descarta campos que não são do catálogo e não aceita segredo como campo comum', async () => {
    await ok('test', { connection: conn('hubspot', { token: 'tok-hub' }, { token: 'tok-hub', extra: 'x' }) });
    const r = await call('test', { connection: conn('hubspot', { token: 'tok-hub' }) });
    expect(r.body).toMatchObject({
      ok: false,
      error: { message: 'Preencha “Token do aplicativo privado”.' },
    });
  });

  it('recusa operação sem suporte no conector', async () => {
    const r = await call('contacts', {
      connection: conn('kenlo', { feedUrl: `${fake.base}/feed/vrsync.xml` }),
      query: 'maria',
    });
    expect(r.body).toMatchObject({ ok: false, error: { code: 'NOT_SUPPORTED' } });
  });
});

describe('XML dos portais (ImobiBrasil, Kenlo, outros)', () => {
  const feed = (provider = 'feed-xml') =>
    conn(provider, { feedUrl: `${fake.base}/feed/vrsync.xml`, name: 'Imobzi' });

  it('testa, busca e reaproveita o XML baixado', async () => {
    const t = await ok<{ message: string; capabilities: string[] }>('test', { connection: feed() });
    expect(t.message).toBe('3 imóveis encontrados no XML.');
    expect(t.capabilities).toEqual(['properties']);
    const r = await ok<{ properties: { code: string }[]; total: number }>('properties', {
      connection: feed(),
      query: { text: 'jacarei', purpose: 'aluguel' },
    });
    expect(r.properties.map((p) => p.code)).toEqual(['KT0789']);
    expect(fake.requests.filter((q) => q.path === '/feed/vrsync.xml')).toHaveLength(1);
  });

  it('segue redirecionamento e explica link errado', async () => {
    const r = await ok<{ message: string }>('test', {
      connection: conn('kenlo', { feedUrl: `${fake.base}/feed/redirect` }),
    });
    expect(r.message).toMatch(/3 imóveis/);
    const bad = await call('test', {
      connection: conn('kenlo', { feedUrl: `${fake.base}/feed/nao-existe` }),
    });
    expect(bad.body).toMatchObject({ ok: false, error: { code: 'BAD_RESPONSE' } });
    if (!bad.body.ok) expect(bad.body.error.message).toMatch(/Kenlo Imob respondeu “não encontrado”/);
  });

  it('cadastra lead no ImobiBrasil com os campos da API documentada', async () => {
    const connection = conn(
      'imobibrasil',
      { feedUrl: `${fake.base}/feed/vrsync.xml`, leadWebsite: 'www.exemplo.com.br', leadOrigem: 'inspetor' },
      { leadToken: 'tok-lead' },
    );
    const r = await ok<{ message: string }>('lead', {
      connection,
      lead: { name: 'Maria', email: 'maria@cliente.com', message: 'Quero visitar', propertyCode: 'AP0123' },
    });
    expect(r.message).toBe('Lead cadastrado no ImobiBrasil.');
    const sent = fake.requests.find((q) => q.path === '/leads')!;
    expect(sent.headers.token).toBe('tok-lead');
    expect(JSON.parse(sent.body)).toMatchObject({
      nome: 'Maria',
      email: 'maria@cliente.com',
      referencia: 'AP0123',
      captacao: 'E-mail',
      origem: 'inspetor',
      website: 'www.exemplo.com.br',
    });
    const bad = await call('lead', {
      connection: { ...connection, secrets: { leadToken: 'outro' } },
      lead: { name: 'M', email: 'm@c.com', message: '' },
    });
    expect(bad.body).toMatchObject({ ok: false, error: { code: 'AUTH_FAILED' } });
    const missing = await call('lead', {
      connection: conn('imobibrasil', { feedUrl: 'https://x/feed.xml' }),
      lead: { name: 'M', email: 'm@c.com', message: '' },
    });
    expect(missing.body).toMatchObject({ ok: false, error: { code: 'NOT_SUPPORTED' } });
  });
});

describe('ImobiBrasil: API completa com token', () => {
  beforeEach(() => {
    resetImobibrasilCounters();
    clearImobibrasilCache();
    imobQuota.remaining = Infinity;
  });

  it('gera o token com login e senha do CRM, no formato documentado', async () => {
    const r = await ok<{ token: string; expiresAt: number | null }>('imobibrasil-token', {
      login: 'admin@imob',
      password: 'senha-do-crm',
    });
    expect(r.token).toBe(IMOB_TOKEN);
    expect(r.expiresAt).toBe(Date.parse('2030-01-01T00:00:00Z'));
    const sent = fake.requests.find((q) => q.path.endsWith('/account/login'))!;
    expect(sent.method).toBe('POST');
    expect(JSON.parse(sent.body)).toEqual({
      login: 'admin@imob',
      password: 'senha-do-crm',
      manterLogin: true,
      origin: 'API',
    });
  });

  it('login errado vira mensagem clara, sem repetir a senha', async () => {
    const r = await call('imobibrasil-token', { login: 'admin@imob', password: 'errada' });
    expect(r.body).toMatchObject({ ok: false, error: { code: 'AUTH_FAILED' } });
    if (!r.body.ok) {
      expect(r.body.error.message).toContain('Login ou senha inválidos');
      expect(r.body.error.message).not.toContain('errada');
    }
  });

  it('testa o token pelo cabeçalho X-Authorization: Bearer, sem precisar do XML', async () => {
    const r = await ok<{ message: string }>('test', {
      connection: conn('imobibrasil', {}, { apiToken: IMOB_TOKEN }),
    });
    expect(r.message).toBe('Token da API aceito no servidor 2, conta ativa (vale até 31/12/2029).');
    const sent = fake.requests.find((q) => q.path.startsWith('/imob2'))!;
    expect(sent.headers['x-authorization']).toBe(`Bearer ${IMOB_TOKEN}`);

    const bad = await call('test', { connection: conn('imobibrasil', {}, { apiToken: 'outro.token.x' }) });
    expect(bad.body).toMatchObject({ ok: false, error: { code: 'AUTH_FAILED' } });

    const none = await call('test', { connection: conn('imobibrasil') });
    expect(none.body).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
  });

  it('usa o servidor da conta escolhido (1 ou 2); outro valor é recusado sem pedido', async () => {
    const s1 = conn('imobibrasil', { apiServer: '1' }, { apiToken: IMOB_TOKEN_S1 });
    expect((await ok<{ message: string }>('test', { connection: s1 })).message).toBe(
      'Token da API aceito no servidor 1, conta ativa.',
    );
    expect(fake.requests.at(-1)!.path).toBe('/imobapi1/v1/app/account/status');
    expect(fake.requests.at(-1)!.headers['x-authorization']).toBe(`Bearer ${IMOB_TOKEN_S1}`);

    // mesma conta apontando para o servidor 2: o ImobiBrasil recusa e a mensagem diz o que fazer
    const wrong = await call('test', {
      connection: conn('imobibrasil', { apiServer: '2' }, { apiToken: IMOB_TOKEN_S1 }),
    });
    expect(wrong.body).toMatchObject({ ok: false, error: { code: 'AUTH_FAILED' } });

    fake.requests.length = 0;
    const bad = await call('test', {
      connection: conn('imobibrasil', { apiServer: 'https://evil.example/' }, { apiToken: IMOB_TOKEN }),
    });
    expect(bad.body).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    expect(fake.requests).toHaveLength(0);
  });

  it('token vencido é avisado sem gastar pedido no ImobiBrasil', async () => {
    const old = `x.${Buffer.from(JSON.stringify({ exp: 1_600_000_000 })).toString('base64url')}.y`;
    const r = await call('test', { connection: conn('imobibrasil', {}, { apiToken: old }) });
    expect(r.body).toMatchObject({ ok: false, error: { code: 'AUTH_FAILED' } });
    expect(fake.requests).toHaveLength(0);
  });

  it('para antes do limite de 20 pedidos por minuto (o ImobiBrasil bloquearia o token)', async () => {
    const connection = conn('imobibrasil', {}, { apiToken: IMOB_TOKEN });
    for (let i = 0; i < 18; i++) await ok('test', { connection });
    const r = await call('test', { connection });
    expect(r.body).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(fake.requests.filter((q) => q.path.startsWith('/imob2'))).toHaveLength(18);
  });

  it('manda o token como pede o ImobiBrasil (X-Authorization) e como diz o api.json (token)', async () => {
    await ok('test', { connection: conn('imobibrasil', {}, { apiToken: IMOB_TOKEN }) });
    const sent = fake.requests.find((q) => q.path === '/imob2/v1/app/account/status')!;
    expect(sent.headers['x-authorization']).toBe(`Bearer ${IMOB_TOKEN}`);
    expect(sent.headers.token).toBe(IMOB_TOKEN);
  });

  it('falha passageira (503) na leitura: tenta de novo sozinho, sem "cair"', async () => {
    imobFlaky.lista503 = 1;
    const r = await ok<{ properties: unknown[] }>('properties', {
      connection: conn('imobibrasil', {}, { apiToken: IMOB_TOKEN }),
      query: { text: 'AP-501' },
    });
    expect(r.properties).toHaveLength(1);
    expect(fake.requests.filter((q) => q.path === '/imob2/v1/app/imovel/lista')).toHaveLength(2);
  });

  it('token vencido: com "renovar sozinho", faz login de novo, refaz o pedido e devolve o token novo', async () => {
    const r = await call('properties', {
      connection: conn(
        'imobibrasil',
        { apiLogin: 'admin@imob' },
        { apiToken: 'token-antigo-que-venceu-123456', apiPassword: 'senha-do-crm' },
      ),
      query: { text: 'AP-501' },
    });
    expect(r.body).toMatchObject({ ok: true, renovado: { apiToken: IMOB_TOKEN } });
    // Sem a senha guardada, o erro diz o que fazer.
    const sem = await call('properties', {
      connection: conn(
        'imobibrasil',
        { apiLogin: 'admin@imob' },
        { apiToken: 'token-antigo-que-venceu-123456' },
      ),
      query: { text: 'AP-501' },
    });
    expect(sem.body).toMatchObject({ ok: false, error: { code: 'AUTH_FAILED' } });
    expect((sem.body as { renovado?: unknown }).renovado).toBeUndefined();
  });

  it('teste do token: conta sem a rota de status vale pela lista; servidor errado é apontado', async () => {
    imobFlaky.semStatus = true;
    try {
      const r = await ok<{ message: string }>('test', {
        connection: conn('imobibrasil', {}, { apiToken: IMOB_TOKEN }),
      });
      expect(r.message).toContain('Token da API aceito no servidor 2');
    } finally {
      imobFlaky.semStatus = false;
    }
    const wrong = await call('test', {
      connection: conn('imobibrasil', { apiServer: '2' }, { apiToken: IMOB_TOKEN_S1 }),
    });
    expect(wrong.body).toMatchObject({ ok: false, error: { code: 'AUTH_FAILED' } });
    if (!wrong.body.ok) expect(wrong.body.error.message).toContain('fica no servidor 1');
  });

  it('busca imóveis pela API (lista + dados) quando não há XML', async () => {
    const connection = conn(
      'imobibrasil',
      { propertyUrl: 'https://site.com/imovel/{codigo}' },
      { apiToken: IMOB_TOKEN },
    );
    const r = await ok<{ properties: Record<string, unknown>[]; total: number }>('properties', {
      connection,
      query: { text: 'Centro', purpose: 'venda', minBedrooms: 2 },
    });
    expect(r.properties).toEqual([
      expect.objectContaining({
        code: 'AP-501',
        title: 'Apartamento 2 dormitórios no Centro',
        type: 'Apartamento',
        purpose: 'venda',
        salePrice: 420000,
        bedrooms: 2,
        neighborhood: 'Centro',
        city: 'Jacareí',
        state: 'SP',
        address: 'Rua XV, 100',
        area: 68.5,
        suites: 1,
        parking: 1,
        photo: 'https://fotos.example/501-b.jpg', // a de destaque, como no XML
        url: 'https://site.com/imovel/AP-501',
        description: 'Apartamento perto do centro, sacada.',
      }),
    ]);
    const lista = fake.requests.find((q) => q.path === '/imob2/v1/app/imovel/lista')!;
    expect(Object.fromEntries(lista.query)).toMatchObject({
      status: 'ativo',
      bairro: 'Centro',
      per_page: '8',
    });
    expect(fake.requests.filter((q) => q.path.startsWith('/imob2/v1/app/imovel/dados/'))).toHaveLength(2);

    // código → referência; cidade quando o bairro não acha; detalhes ficam em cache
    fake.requests.length = 0;
    const byCode = await ok<{ properties: { code: string }[] }>('properties', {
      connection,
      query: { text: 'CA-502' },
    });
    expect(byCode.properties.map((p) => p.code)).toEqual(['CA-502']);
    expect(fake.requests.map((q) => q.path)).toEqual(['/imob2/v1/app/imovel/lista']);
    const byCity = await ok<{ properties: unknown[] }>('properties', {
      connection,
      query: { text: 'Jacareí' },
    });
    expect(byCity.properties).toHaveLength(2);

    const none = await ok<{ properties: unknown[] }>('properties', {
      connection,
      query: { text: 'Bairro X' },
    });
    expect(none.properties).toEqual([]);
  });

  it('com XML e token, a busca usa o XML (não gasta a cota da API)', async () => {
    const r = await ok<{ properties: unknown[] }>('properties', {
      connection: conn('imobibrasil', { feedUrl: `${fake.base}/feed/vrsync.xml` }, { apiToken: IMOB_TOKEN }),
      query: { text: '' },
    });
    expect(r.properties.length).toBeGreaterThan(0);
    expect(fake.requests.some((q) => q.path.startsWith('/imob2'))).toBe(false);
  });

  it('segue a cota do ImobiBrasil: X-RateLimit-Remaining 0 e 429 com Retry-After', async () => {
    const connection = conn('imobibrasil', { apiLogin: 'admin@imob' }, { apiToken: IMOB_TOKEN });
    imobQuota.remaining = 1;
    await ok('test', { connection }); // última vaga: a resposta diz que sobrou 0
    const paused = await call('test', { connection });
    expect(paused.body).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(fake.requests.filter((q) => q.path.startsWith('/imob2'))).toHaveLength(1); // nem chegou a pedir

    resetImobibrasilCounters();
    imobQuota.remaining = 0;
    const limited = await call('test', { connection });
    expect(limited.body).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    if (!limited.body.ok) expect(limited.body.error.message).toContain('37 segundos');
    imobQuota.remaining = Infinity;
    const again = await call('test', { connection });
    expect(again.body).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } }); // respeita o Retry-After
  });

  it('a cota é da conta: dois tokens do mesmo login dividem as 18 vagas', async () => {
    const a = conn('imobibrasil', { apiLogin: 'admin@imob' }, { apiToken: IMOB_TOKEN });
    for (let i = 0; i < 18; i++) await ok('test', { connection: a });
    const other = conn('imobibrasil', { apiLogin: 'ADMIN@imob' }, { apiToken: `${IMOB_TOKEN}x` });
    expect((await call('test', { connection: other })).body).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
  });

  it('cadastra o remetente como cliente em POST /pessoa/inserir, com origem E-mail', async () => {
    const connection = conn('imobibrasil', {}, { apiToken: IMOB_TOKEN });
    const r = await ok<{ message: string }>('lead', {
      connection,
      lead: {
        name: 'Maria Souza',
        email: 'maria@cliente.com',
        phone: '(12) 99999-0000',
        message: 'Assunto: Visita\n\nQuero visitar',
        propertyCode: 'AP-501',
      },
    });
    expect(r.message).toBe('Maria Souza cadastrado como cliente no ImobiBrasil (código 9001).');
    const sent = fake.requests.find((q) => q.path === '/imob2/v1/app/pessoa/inserir')!;
    expect(sent.method).toBe('POST');
    expect(sent.headers['x-authorization']).toBe(`Bearer ${IMOB_TOKEN}`);
    expect(sent.headers['content-type']).toBe('application/json');
    const body = JSON.parse(sent.body) as Record<string, unknown>;
    expect(body).toMatchObject({
      tipoCadastro: 'cliente',
      nomeResponsavel: 'Maria Souza',
      tipoPessoa: 'F',
      status: 'Ativo',
      email: 'maria@cliente.com',
      telefone1: '(12) 99999-0000',
      origemCaptacao: 'E-mail',
      maisInfo: 'Imóvel de interesse: AP-501\n\nAssunto: Visita\n\nQuero visitar',
    });
    expect(body.clienteDesde).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(body).not.toHaveProperty('razaoSocial');
    // a API de leads antiga não é usada quando há token
    expect(fake.requests.some((q) => q.path === '/leads')).toBe(false);

    const dup = await call('lead', {
      connection,
      lead: { name: 'X', email: 'ja@cadastrado.com', message: '' },
    });
    expect(dup.body).toMatchObject({ ok: false, error: { code: 'BAD_RESPONSE' } });
    if (!dup.body.ok) expect(dup.body.error.message).toBe('O ImobiBrasil respondeu: E-mail já cadastrado.');
  });

  it('pessoa jurídica leva a razão social; campos vazios não vão', () => {
    const body = personBody(
      { name: 'Lima Engenharia', email: 'contato@lima.com', message: '', personType: 'J', phone: ' ' },
      new Date('2026-10-23T02:00:00Z'),
    );
    expect(body).toEqual({
      tipoCadastro: 'cliente',
      nomeResponsavel: 'Lima Engenharia',
      tipoPessoa: 'J',
      status: 'Ativo',
      razaoSocial: 'Lima Engenharia',
      email: 'contato@lima.com',
      clienteDesde: '22/10/2026', // 23h de Brasília ainda é dia 22
      origemCaptacao: 'E-mail',
    });
  });

  it('acha o token na resposta do login em formatos diferentes', () => {
    const t = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLWRvLXRva2Vu';
    expect(tokenFromLogin({ token: t })).toBe(t);
    expect(tokenFromLogin({ data: { access_token: `Bearer ${t}` } })).toBe(t);
    expect(tokenFromLogin({ result: { user: { jwt: t } } })).toBe(t);
    expect(tokenFromLogin({ status: true, resultSet: { AccessToken: t } })).toBe(t);
    expect(tokenFromLogin({ status: true, resultSet: t })).toBe(t);
    expect(tokenFromLogin({ status: true, resultSet: { sessao: { tokenDeAcesso: t } } })).toBe(t);
    expect(tokenFromLogin({ status: true, resultSet: [{ qualquerCampo: t }] })).toBe(t);
    expect(tokenFromLogin({ refreshToken: t })).toBeNull(); // o de renovação não abre a API
    expect(tokenFromLogin({ status: true })).toBeNull();
  });

  it('login: token em resultSet, como texto ou no cabeçalho; status false é senha errada', async () => {
    for (const login of ['resultset@imob', 'texto@imob', 'cabecalho@imob'])
      expect(
        (await ok<{ token: string }>('imobibrasil-token', { login, password: 'senha-do-crm' })).token,
      ).toBe(IMOB_TOKEN);
    const wrong = await call('imobibrasil-token', { login: 'falso@imob', password: 'qualquer' });
    expect(wrong.body).toMatchObject({ ok: false, error: { code: 'AUTH_FAILED' } });
    if (!wrong.body.ok) expect(wrong.body.error.message).toContain('Usuário ou senha incorretos');
    // Formato desconhecido: a mensagem mostra só os nomes dos campos, para o suporte achar o token.
    const odd = await call('imobibrasil-token', { login: 'estranho@imob', password: 'senha-do-crm' });
    expect(odd.body).toMatchObject({ ok: false, error: { code: 'BAD_RESPONSE' } });
    if (!odd.body.ok) {
      expect(odd.body.error.message).toContain('resultSet: {idUsuario, nome, hash}');
      expect(odd.body.error.message).not.toContain('abc');
    }
  });
});

describe('Vista', () => {
  const vista = (key = 'chave-vista') =>
    conn('vista', { host: `${fake.base}/vista`, propertyUrl: 'https://site.com/imovel/{codigo}' }, { key });

  it('conecta, conta imóveis e recusa chave errada', async () => {
    expect((await ok<{ message: string }>('test', { connection: vista() })).message).toBe(
      'Conectado: 2 imóveis no Vista.',
    );
    expect((await call('test', { connection: vista('errada') })).body).toMatchObject({
      ok: false,
      error: { code: 'AUTH_FAILED' },
    });
  });

  it('busca imóveis, repete com campos mínimos se a conta recusar algum, e tenta a cidade', async () => {
    const r = await ok<{ properties: Record<string, unknown>[] }>('properties', {
      connection: vista(),
      query: { text: 'jacareí', purpose: 'aluguel' },
    });
    expect(r.properties).toHaveLength(1);
    expect(r.properties[0]).toMatchObject({
      code: '102',
      rentPrice: 2500,
      purpose: 'aluguel',
      url: 'https://site.com/imovel/102',
    });
    const first = fake.requests.find((q) => q.path === '/vista/imoveis/listar')!;
    expect(first.headers.accept).toBe('application/json');
    const byCode = await ok<{ properties: Record<string, unknown>[] }>('properties', {
      connection: vista(),
      query: { text: '101' },
    });
    expect(byCode.properties[0]).toMatchObject({
      code: '101',
      salePrice: 380000,
      bedrooms: 2,
      photo: 'https://cdn.vistahost.com.br/101.jpg',
    });
  });

  it('acha cliente pelo e-mail', async () => {
    const r = await ok<{ contacts: unknown[] }>('contacts', {
      connection: vista(),
      query: 'maria@cliente.com',
    });
    expect(r.contacts).toEqual([
      { id: '9', name: 'Maria Souza', emails: ['maria@cliente.com'], phones: ['(12) 99999-0000'] },
    ]);
  });
});

describe('Jetimob', () => {
  const jet = conn('jetimob', {}, { key: 'chave-jet' });

  it('busca por código direto na API e por texto na lista completa (paginada)', async () => {
    expect((await ok<{ message: string }>('test', { connection: jet })).message).toBe(
      'Conectado: 150 imóveis no Jetimob.',
    );
    const code = await ok<{ properties: { code: string; photo: string }[] }>('properties', {
      connection: jet,
      query: { text: '1005' },
    });
    expect(code.properties[0]).toMatchObject({ code: '1005', photo: 'https://img.jetimob.com/1005.jpg' });
    const text = await ok<{ properties: { code: string }[] }>('properties', {
      connection: jet,
      query: { text: 'parque california' },
    });
    expect(text.properties.map((p) => p.code)).toEqual(['1149']);
    expect(fake.requests.filter((q) => q.query.get('page') === '2')).toHaveLength(1);
  });

  it('recusa chave com caracteres estranhos antes de chamar a API', async () => {
    const r = await call('test', { connection: conn('jetimob', {}, { key: '../admin' }) });
    expect(r.body).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
  });
});

describe('CRMs de vendas', () => {
  it('HubSpot: busca exata por e-mail com token Bearer', async () => {
    const r = await ok<{ contacts: unknown[] }>('contacts', {
      connection: conn('hubspot', { portalId: '123' }, { token: 'tok-hub' }),
      query: 'joao@cliente.com',
    });
    expect(r.contacts).toEqual([
      {
        id: '51',
        name: 'João Lima',
        emails: ['joao@cliente.com'],
        phones: ['+55 12 98888-1111'],
        company: 'Lima Engenharia',
        url: 'https://app.hubspot.com/contacts/123/record/0-1/51',
      },
    ]);
    const sent = JSON.parse(fake.requests.at(-1)!.body);
    expect(sent.filterGroups[0].filters[0]).toEqual({
      propertyName: 'email',
      operator: 'EQ',
      value: 'joao@cliente.com',
    });
  });

  it('Pipedrive: valida subdomínio e normaliza e-mails/telefones', async () => {
    const connection = conn('pipedrive', { domain: 'exemplo' }, { token: 'tok-pipe' });
    expect((await ok<{ message: string }>('test', { connection })).message).toBe(
      'Conectado ao Pipedrive de Imobiliária Exemplo.',
    );
    const r = await ok<{ contacts: Record<string, unknown>[] }>('contacts', {
      connection,
      query: 'ana@cliente.com',
    });
    expect(r.contacts[0]).toMatchObject({
      name: 'Ana Paula',
      emails: ['ana@cliente.com'],
      phones: ['12 3333-4444'],
      company: 'Paula ME',
    });
    const sent = fake.requests.at(-1)!;
    expect(sent.query.get('fields')).toBe('email');
    expect(sent.query.get('exact_match')).toBe('true');
    const bad = await call('contacts', {
      connection: conn('pipedrive', { domain: 'evil.com/x' }, { token: 'tok-pipe' }),
      query: 'ana',
    });
    expect(bad.body).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
  });

  it('RD Station CRM: confirma o e-mail exato', async () => {
    const r = await ok<{ contacts: { id: string }[] }>('contacts', {
      connection: conn('rdstation-crm', {}, { token: 'tok-rd' }),
      query: 'carla@cliente.com',
    });
    expect(r.contacts.map((c) => c.id)).toEqual(['a2']);
  });

  it('Bitrix24: usa o webhook e monta o link do contato', async () => {
    const connection = conn('bitrix24', {}, { webhookUrl: `${fake.base}/rest/1/abc123/` });
    const r = await ok<{ contacts: Record<string, unknown>[] }>('contacts', {
      connection,
      query: 'bia@cliente.com',
    });
    expect(r.contacts[0]).toMatchObject({
      name: 'Bia Ramos',
      emails: ['bia@cliente.com'],
      url: `${fake.base}/crm/contact/details/33/`,
    });
    const wrong = await call('test', {
      connection: conn('bitrix24', {}, { webhookUrl: `${fake.base}/rest/1/zzz/` }),
    });
    expect(wrong.body).toMatchObject({ ok: false, error: { code: 'AUTH_FAILED' } });
    const malformed = await call('test', {
      connection: conn('bitrix24', {}, { webhookUrl: `${fake.base}/qualquer` }),
    });
    expect(malformed.body).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
  });
});

describe('API personalizada', () => {
  const custom = () =>
    conn(
      'custom',
      {
        name: 'Meu CRM',
        contactsUrl: `${fake.base}/custom/clientes?busca={q}`,
        propertiesUrl: `${fake.base}/custom/imoveis`,
        headerName: 'X-Api-Key',
        contactsPath: 'dados',
        contactMap: '{"id":"codigo","email":"contato.email","phone":"contato.celular"}',
        propertyMap: '{"code":"ref","salePrice":"preco","neighborhood":"local.bairro","city":"local.cidade"}',
      },
      { headerValue: 'segredo' },
    );

  it('mapeia clientes e imóveis pelos caminhos informados', async () => {
    expect((await ok<{ message: string }>('test', { connection: custom() })).message).toMatch(
      /clientes OK.*imóveis OK \(2 imóveis lidos\)/,
    );
    const c = await ok<{ contacts: unknown[] }>('contacts', { connection: custom(), query: 'paulo' });
    expect(c.contacts).toEqual([
      { id: '1', name: 'Paulo Reis', emails: ['paulo@cliente.com'], phones: ['12 9 1111-2222'] },
    ]);
    // Sem {q} no endereço de imóveis: o filtro por texto é feito aqui.
    const p = await ok<{ properties: Record<string, unknown>[] }>('properties', {
      connection: custom(),
      query: { text: 'rio comprido' },
    });
    expect(p.properties).toEqual([
      expect.objectContaining({ code: 'T-2', title: 'Terreno 500 m²', salePrice: 320000, purpose: 'venda' }),
    ]);
  });

  it('explica JSON inválido e token recusado (sem mostrar o endereço com segredo)', async () => {
    const bad = await call('contacts', {
      connection: { ...custom(), settings: { ...custom().settings, contactMap: '{nome' } },
      query: 'paulo',
    });
    expect(bad.body).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    const denied = await call('contacts', {
      connection: { ...custom(), secrets: { headerValue: 'x' } },
      query: 'paulo',
    });
    expect(denied.body).toMatchObject({
      ok: false,
      error: { code: 'AUTH_FAILED', message: expect.stringContaining('Meu CRM') },
    });
  });
});

describe('proteções de rede', () => {
  const strict = createHttpClient({ allowPrivateHosts: false, allowedHosts: [] });

  it('bloqueia localhost, IP interno e http sem TLS', async () => {
    await expect(strict('https://127.0.0.1/x')).rejects.toMatchObject({ code: 'HOST_NOT_ALLOWED' });
    await expect(strict('https://localhost/x')).rejects.toMatchObject({ code: 'HOST_NOT_ALLOWED' });
    await expect(strict('https://[::1]/x')).rejects.toMatchObject({ code: 'HOST_NOT_ALLOWED' });
    await expect(strict('http://example.com/x')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(strict('https://user:pass@example.com/x')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(strict('ftp://example.com/x')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('bloqueia nomes que resolvem para rede interna (checagem na conexão)', async () => {
    await expect(strict('https://localtest.me/')).rejects.toMatchObject({
      code: expect.stringMatching(/HOST_NOT_ALLOWED|CONNECTION_FAILED/),
    });
  });

  it('respeita CRM_ALLOWED_HOSTS, exceto para endereços fixos dos fornecedores', async () => {
    const listed = createHttpClient({ allowPrivateHosts: false, allowedHosts: ['*.exemplo.com.br'] });
    await expect(listed('https://outro.com/feed.xml')).rejects.toMatchObject({ code: 'HOST_NOT_ALLOWED' });
    await expect(listed('https://127.0.0.1/x', { fixedHost: true })).rejects.toMatchObject({
      code: 'HOST_NOT_ALLOWED',
    });
  });

  it('limita o tamanho da resposta', async () => {
    const lax = createHttpClient({ allowPrivateHosts: true, allowedHosts: [] });
    await expect(lax(`${fake.base}/feed/huge`, { maxBytes: 1024 * 1024 })).rejects.toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  it('descompacta gzip', async () => {
    const lax = createHttpClient({ allowPrivateHosts: true, allowedHosts: [] });
    const res = await lax(`${fake.base}/jetimob/webservice/chave-jet/imoveis?page=1&pageSize=1`);
    expect(JSON.parse(res.text()).total).toBe(150);
  });
});
