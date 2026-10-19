// @vitest-environment node
import type { HttpClient, HttpResponse } from '../../crm/http.js';
import type { ServerConfig } from '../config.js';
import { handleMailRequest, setRdapLookup } from '../handlers.js';
import { createRdapLookup, IANA_BOOTSTRAP } from '../rdap.js';

function response(status: number, body: unknown): HttpResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, headers: {}, body: Buffer.from(text), text: () => text };
}

const BOOTSTRAP = {
  services: [
    [['br'], ['https://rdap.registro.br/']],
    [['com', 'net'], ['https://rdap.verisign.com/com/v1/']],
  ],
};

function fakeHttp(routes: Record<string, () => HttpResponse>) {
  const calls: string[] = [];
  const http: HttpClient = async (url) => {
    calls.push(url);
    const route = routes[url];
    if (!route) throw new Error(`sem rota: ${url}`);
    return route();
  };
  return { http, calls };
}

const registration = (date: string) => ({
  objectClassName: 'domain',
  events: [
    { eventAction: 'last changed', eventDate: '2026-10-01T00:00:00Z' },
    { eventAction: 'registration', eventDate: date },
  ],
});

describe('idade de domínios pelo RDAP (SEG-03)', () => {
  it('usa a tabela da IANA e lê a data de registro', async () => {
    const { http, calls } = fakeHttp({
      [IANA_BOOTSTRAP]: () => response(200, BOOTSTRAP),
      'https://rdap.registro.br/domain/imobiliaria.com.br': () =>
        response(200, registration('2009-03-12T10:00:00Z')),
      'https://rdap.verisign.com/com/v1/domain/golpe-novo.com': () =>
        response(200, registration('2026-10-15T08:00:00Z')),
    });
    const lookup = createRdapLookup({ http });
    const r = await lookup(['imobiliaria.com.br', 'golpe-novo.com']);
    expect(r).toEqual([
      { domain: 'imobiliaria.com.br', createdAt: '2009-03-12T10:00:00.000Z', status: 'ok' },
      { domain: 'golpe-novo.com', createdAt: '2026-10-15T08:00:00.000Z', status: 'ok' },
    ]);
    expect(calls[0]).toBe(IANA_BOOTSTRAP);
  });

  it('guarda em cache e não repete a consulta', async () => {
    let n = 0;
    const { http } = fakeHttp({
      [IANA_BOOTSTRAP]: () => response(200, BOOTSTRAP),
      'https://rdap.registro.br/domain/a.com.br': () => {
        n++;
        return response(200, registration('2020-01-01T00:00:00Z'));
      },
    });
    const lookup = createRdapLookup({ http });
    await Promise.all([lookup(['a.com.br']), lookup(['a.com.br', 'A.com.br'])]);
    await lookup(['a.com.br']);
    expect(n).toBe(1);
  });

  it('cache expira: falha volta a ser consultada antes do sucesso', async () => {
    let t = 0;
    let n = 0;
    const { http } = fakeHttp({
      [IANA_BOOTSTRAP]: () => response(200, BOOTSTRAP),
      'https://rdap.registro.br/domain/b.com.br': () => {
        n++;
        return response(503, 'fora do ar');
      },
    });
    const lookup = createRdapLookup({ http, now: () => t, failTtlMs: 1000, okTtlMs: 10_000 });
    expect((await lookup(['b.com.br']))[0]!.status).toBe('indisponivel');
    t = 500;
    await lookup(['b.com.br']);
    expect(n).toBe(1);
    t = 1500;
    await lookup(['b.com.br']);
    expect(n).toBe(2);
  });

  it('não encontrado, erro de rede e resposta estranha não quebram nada', async () => {
    const { http } = fakeHttp({
      [IANA_BOOTSTRAP]: () => response(200, BOOTSTRAP),
      'https://rdap.registro.br/domain/nao-existe.com.br': () => response(404, {}),
      'https://rdap.registro.br/domain/estranho.com.br': () => response(200, '<html>não é json</html>'),
      'https://rdap.registro.br/domain/sem-data.com.br': () => response(200, { events: [] }),
    });
    const lookup = createRdapLookup({ http });
    const r = await lookup(['nao-existe.com.br', 'estranho.com.br', 'sem-data.com.br', 'cai.com.br']);
    expect(r.map((x) => x.status)).toEqual([
      'nao-encontrado',
      'indisponivel',
      'indisponivel',
      'indisponivel',
    ]);
  });

  it('sem a tabela da IANA, usa os endereços conhecidos; final desconhecido fica indisponível', async () => {
    const { http, calls } = fakeHttp({
      [IANA_BOOTSTRAP]: () => {
        throw new Error('sem internet');
      },
      'https://rdap.registro.br/domain/c.com.br': () => response(200, registration('2015-05-05T00:00:00Z')),
    });
    const lookup = createRdapLookup({ http });
    const r = await lookup(['c.com.br', 'x.zz']);
    expect(r[0]!.status).toBe('ok');
    expect(r[1]!.status).toBe('indisponivel');
    expect(calls.filter((c) => c.includes('.zz'))).toEqual([]);
  });
});

describe('operação domainAge da API', () => {
  const config: ServerConfig = {
    accessCode: 'codigo',
    requireAccessCode: true,
    allowedHosts: [],
    allowPrivateHosts: false,
    crmAllowedHosts: [],
  };
  afterEach(() => setRdapLookup(null));

  it('exige o código de acesso', async () => {
    const r = await handleMailRequest('domainAge', 'POST', { domains: ['a.com.br'] }, undefined, config);
    expect(r.status).toBe(401);
  });

  it('aceita só nomes de domínio (nunca e-mail, URL ou IP) e no máximo 30', async () => {
    setRdapLookup(async (d) => d.map((domain) => ({ domain, createdAt: null, status: 'ok' as const })));
    for (const bad of [['ana@cliente.com.br'], ['https://x.com'], ['10.0.0.1'], ['localhost'], []]) {
      const r = await handleMailRequest('domainAge', 'POST', { domains: bad }, 'codigo', config);
      expect(r.status, JSON.stringify(bad)).toBe(400);
    }
    const many = Array.from({ length: 31 }, (_, i) => `d${i}.com.br`);
    expect((await handleMailRequest('domainAge', 'POST', { domains: many }, 'codigo', config)).status).toBe(
      400,
    );
    const ok = await handleMailRequest(
      'domainAge',
      'POST',
      { domains: ['Exemplo.COM.br'] },
      'codigo',
      config,
    );
    expect(ok.status).toBe(200);
    expect((ok.body as { ok: true; data: { results: { domain: string }[] } }).data.results[0]!.domain).toBe(
      'exemplo.com.br',
    );
  });

  it('DOMAIN_AGE_LOOKUP=off desliga a consulta', async () => {
    let called = false;
    setRdapLookup(async () => {
      called = true;
      return [];
    });
    const r = await handleMailRequest('domainAge', 'POST', { domains: ['a.com.br'] }, 'codigo', {
      ...config,
      domainAgeLookup: false,
    });
    expect((r.body as { ok: true; data: { results: { status: string }[] } }).data.results[0]!.status).toBe(
      'desligado',
    );
    expect(called).toBe(false);
  });
});
