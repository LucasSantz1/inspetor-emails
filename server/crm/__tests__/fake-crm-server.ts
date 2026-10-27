import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Servidor HTTP local que imita as APIs dos CRMs (formatos tirados da documentação pública
 * de cada fornecedor). Registra os pedidos para os testes conferirem autenticação e filtros.
 */

export interface Recorded {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: http.IncomingHttpHeaders;
  body: string;
}

const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8');

const VISTA_KEY = 'chave-vista';
export const IMOB_TOKEN_S1 = 'token-de-conta-no-servidor-1';
/** JWT de mentira (assinatura qualquer) com validade em 2030-01-01. */
export const IMOB_TOKEN = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: 1, exp: 1893456000 })).toString('base64url')}.assinatura`;
const VISTA_PROPS: Record<string, Record<string, unknown>> = {
  '101': {
    Codigo: '101',
    Categoria: 'Apartamento',
    Bairro: 'Centro',
    Cidade: 'Jacareí',
    UF: 'SP',
    ValorVenda: '380000',
    ValorLocacao: '0',
    Dormitorios: '2',
    Vagas: '1',
    AreaPrivativa: '62',
    FotoDestaque: 'https://cdn.vistahost.com.br/101.jpg',
    TituloSite: 'Apartamento no Centro',
  },
  '102': {
    Codigo: '102',
    Categoria: 'Casa',
    Bairro: 'Vila Branca',
    Cidade: 'Jacareí',
    ValorVenda: '0',
    ValorLocacao: '2500',
    Dormitorios: '3',
  },
};

/** Imóveis da conta no servidor 2, no formato do api.json do ImobiBrasil. */
const IMOB_DADOS: Record<string, Record<string, unknown>> = {
  '501': {
    codigoImovel: 501,
    referenciaImovel: 'AP-501',
    finalidadeImovel: 'Venda',
    descricaoTipoImovel: 'Apartamento',
    dormitorios: 2,
    suites: 1,
    banheiros: 2,
    garagem: 1,
    valorEsperado: '420000.00',
    descricaoImovel: '<p>Apartamento perto do centro, sacada.</p>',
    seoTitulo: 'Apartamento 2 dormitórios no Centro',
    // Formato do api.json: endereço, área e imagens como listas.
    endereco: [{ bairro: 'Centro', cidade: 'Jacareí', estado: 'SP', logradouro: 'Rua XV', numero: '100' }],
    area: [{ privativa: [{ valor: '68,50', tipo: 'm²' }], total: [{ valor: '90', tipo: 'm²' }] }],
    imagens: [
      { url: 'https://fotos.example/501-a.jpg', destaque: false },
      { url: 'https://fotos.example/501-b.jpg', destaque: true },
    ],
  },
  '502': {
    codigoImovel: 502,
    referenciaImovel: 'CA-502',
    finalidadeImovel: 'Locação',
    descricaoTipoImovel: 'Casa',
    dormitorios: 3,
    valorEsperado: 2800,
    bairro: 'Centro',
    cidade: 'Jacareí',
  },
};

/** Cota simulada: `imobQuota.remaining` vai a 0 e depois responde 429 com Retry-After. */
export const imobQuota = { remaining: Infinity as number, retryAfter: 37 };
/** Falhas simuladas: `lista503` respostas 503 na lista; `semStatus`: a conta não libera /account/status. */
export const imobFlaky = { lista503: 0, semStatus: false };

function imobibrasilApi2(req: Recorded, res: http.ServerResponse) {
  if (imobQuota.remaining <= 0) {
    res.setHeader('Retry-After', String(imobQuota.retryAfter));
    return json(res, 429, { status: false, message: 'Limite de requisições atingido.' });
  }
  if (Number.isFinite(imobQuota.remaining)) {
    imobQuota.remaining--;
    res.setHeader('X-RateLimit-Limit', '20');
    res.setHeader('X-RateLimit-Remaining', String(imobQuota.remaining));
  }
  const path = req.path.replace(/^\/v1\/app/, '');
  if (path === '/account/status') {
    if (imobFlaky.semStatus)
      return json(res, 401, { status: false, resultSet: 'Sem permissão para esta rota' });
    return json(res, 200, { status: true, resultSet: { statusConta: true } });
  }
  if (path === '/imovel/lista' && imobFlaky.lista503 > 0) {
    imobFlaky.lista503--;
    return json(res, 503, { status: false, message: 'Serviço indisponível' });
  }
  if (path === '/pessoa/inserir' && req.method === 'POST') {
    const body = JSON.parse(req.body) as Record<string, unknown>;
    if (!body.nomeResponsavel || !['F', 'J'].includes(String(body.tipoPessoa)))
      return json(res, 400, { status: false, resultSet: 'Informe o nome do responsável e o tipo de pessoa' });
    if (body.email === 'ja@cadastrado.com')
      return json(res, 400, { status: false, resultSet: 'E-mail já cadastrado' });
    return json(res, 200, { status: true, resultSet: { codigoPessoa: 9001 } });
  }
  if (path === '/imovel/lista') {
    const q = req.query;
    let rows = Object.values(IMOB_DADOS);
    if (q.get('referencia')) rows = rows.filter((r) => r.referenciaImovel === q.get('referencia'));
    const where = (r: Record<string, unknown>, k: string) =>
      r[k] ?? (r.endereco as Record<string, unknown>[] | undefined)?.[0]?.[k];
    if (q.get('bairro')) rows = rows.filter((r) => where(r, 'bairro') === q.get('bairro'));
    if (q.get('cidade')) rows = rows.filter((r) => where(r, 'cidade') === q.get('cidade'));
    if (!rows.length) return json(res, 400, { status: false, resultSet: 'Nenhum imóvel encontrado' });
    return json(res, 200, {
      status: true,
      resultSet: {
        page: 1,
        total_pages: 1,
        per_page: Number(q.get('per_page') ?? 10),
        total_items: rows.length,
        total_data: rows.length,
        data: rows.map((r) => ({
          codigoImovel: r.codigoImovel,
          referenciaImovel: r.referenciaImovel,
          statusImovel: true,
        })),
      },
    });
  }
  const dados = /^\/imovel\/dados\/(\d+)$/.exec(path);
  if (dados) {
    const r = IMOB_DADOS[dados[1]!];
    return r
      ? json(res, 200, { status: true, resultSet: r })
      : json(res, 400, { status: false, resultSet: 'Código do imóvel inválido' });
  }
  return json(res, 404, { status: false, resultSet: 'Rota não encontrada' });
}

function json(res: http.ServerResponse, status: number, body: unknown, gzip = false) {
  const data = Buffer.from(JSON.stringify(body));
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  if (gzip) {
    res.setHeader('Content-Encoding', 'gzip');
    res.end(zlib.gzipSync(data));
  } else res.end(data);
}

function vista(req: Recorded, res: http.ServerResponse) {
  if (req.query.get('key') !== VISTA_KEY)
    return json(res, 401, { status: 401, message: 'A chave informada não é válida' });
  if (req.headers.accept !== 'application/json')
    return json(res, 400, { status: 400, message: 'Envie Accept: application/json' });
  const pesquisa = JSON.parse(req.query.get('pesquisa') ?? '{}') as {
    fields: string[];
    filter?: Record<string, unknown[] | string>;
  };
  if (req.path === '/imoveis/listar') {
    if (pesquisa.fields.includes('DescricaoWeb')) {
      return json(res, 400, { status: 400, message: ['Campo DescricaoWeb não está disponível'] });
    }
    let list = Object.values(VISTA_PROPS);
    const f = pesquisa.filter ?? {};
    if (typeof f.Codigo === 'string') list = list.filter((p) => p.Codigo === f.Codigo);
    if (Array.isArray(f.Bairro))
      list = list.filter((p) =>
        String(p.Bairro)
          .toLowerCase()
          .includes(String((f.Bairro as unknown[])[1]).toLowerCase()),
      );
    if (Array.isArray(f.Cidade))
      list = list.filter((p) =>
        String(p.Cidade)
          .toLowerCase()
          .includes(String((f.Cidade as unknown[])[1]).toLowerCase()),
      );
    if (Array.isArray(f.ValorLocacao)) list = list.filter((p) => Number(p.ValorLocacao) > 0);
    const out: Record<string, unknown> = {};
    for (const p of list)
      out[String(p.Codigo)] = Object.fromEntries(pesquisa.fields.map((k) => [k, p[k] ?? '']));
    if (req.query.get('showtotal') === '1')
      Object.assign(out, { total: list.length, paginas: 1, pagina: 1, quantidade: 20 });
    return json(res, 200, list.length || req.query.get('showtotal') ? out : []);
  }
  if (req.path === '/clientes/listar') {
    const f = pesquisa.filter ?? {};
    const people = [
      {
        Codigo: '9',
        Nome: 'Maria Souza',
        EmailResidencial: 'maria@cliente.com',
        FoneCelular: '(12) 99999-0000',
      },
    ];
    const hit = people.filter(
      (p) =>
        f.EmailResidencial === p.EmailResidencial ||
        (Array.isArray(f.Nome) && p.Nome.toLowerCase().includes(String(f.Nome[1]).toLowerCase())),
    );
    return json(res, 200, hit.length ? Object.fromEntries(hit.map((p) => [p.Codigo, p])) : []);
  }
  return json(res, 404, {});
}

function jetimob(req: Recorded, res: http.ServerResponse) {
  const m = /^\/webservice\/([^/]+)\/imoveis$/.exec(req.path);
  if (!m) return json(res, 404, {});
  if (m[1] !== 'chave-jet') return json(res, 401, { message: 'unauthorized' });
  const all = Array.from({ length: 150 }, (_, i) => ({
    id_imovel: 1000 + i,
    codigo: String(1000 + i),
    subtipo: i % 2 ? 'Casa' : 'Apartamento',
    contrato: 'Venda',
    valor_venda: 300000 + i * 1000,
    dormitorios: (i % 4) + 1,
    endereco_bairro: i === 149 ? 'Parque Califórnia' : 'Centro',
    endereco_cidade: 'Jacareí',
    imagens: [{ link: `https://img.jetimob.com/${1000 + i}.jpg` }],
  }));
  const codigos = req.query.get('codigos');
  if (codigos) {
    const data = all.filter((p) => codigos.split(',').includes(p.codigo));
    return json(res, 200, { total: data.length, page: 1, pageSize: 100, totalPages: 1, data });
  }
  const page = Number(req.query.get('page') ?? 1);
  const size = Number(req.query.get('pageSize') ?? 100);
  const data = all.slice((page - 1) * size, page * size);
  return json(
    res,
    200,
    { total: all.length, page, pageSize: size, totalPages: Math.ceil(all.length / size), data },
    true,
  );
}

export async function startFakeCrm() {
  const requests: Recorded[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const rec: Recorded = {
        method: req.method ?? 'GET',
        path: url.pathname,
        query: url.searchParams,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      requests.push(rec);
      const [, area, ...rest] = url.pathname.split('/');
      const sub: Recorded = { ...rec, path: `/${rest.join('/')}` };
      switch (area) {
        case 'feed':
          res.setHeader('Content-Type', 'application/xml');
          if (rest[0] === 'vrsync.xml') return res.end(fixture('vrsync.xml'));
          if (rest[0] === 'redirect') {
            res.statusCode = 302;
            res.setHeader('Location', '/feed/vrsync.xml');
            return res.end();
          }
          if (rest[0] === 'huge') {
            res.write('<ListingDataFeed>');
            res.end('x'.repeat(2 * 1024 * 1024));
            return;
          }
          res.statusCode = 404;
          return res.end('não encontrado');
        case 'vista':
          return vista(sub, res);
        case 'jetimob':
          return jetimob(sub, res);
        case 'hubspot': {
          if (rec.headers.authorization !== 'Bearer tok-hub') return json(res, 401, { message: 'invalid' });
          if (sub.path === '/crm/v3/objects/contacts') return json(res, 200, { results: [] });
          const body = JSON.parse(rec.body || '{}') as { filterGroups?: { filters: { value: string }[] }[] };
          const email = body.filterGroups?.[0]?.filters[0]?.value;
          return json(res, 200, {
            total: 1,
            results:
              email === 'joao@cliente.com' || !email
                ? [
                    {
                      id: '51',
                      properties: {
                        firstname: 'João',
                        lastname: 'Lima',
                        email: 'joao@cliente.com',
                        mobilephone: '+55 12 98888-1111',
                        company: 'Lima Engenharia',
                      },
                    },
                  ]
                : [],
          });
        }
        case 'pipedrive':
          if (rec.query.get('api_token') !== 'tok-pipe') return json(res, 401, { success: false });
          if (sub.path === '/api/v1/users/me')
            return json(res, 200, { data: { company_name: 'Imobiliária Exemplo' } });
          return json(res, 200, {
            success: true,
            data: {
              items: [
                {
                  result_score: 1,
                  item: {
                    id: 7,
                    name: 'Ana Paula',
                    emails: ['ana@cliente.com'],
                    phones: [{ value: '12 3333-4444' }],
                    organization: { name: 'Paula ME' },
                  },
                },
              ],
            },
          });
        case 'rd':
          if (rec.query.get('token') !== 'tok-rd') return json(res, 401, {});
          return json(res, 200, {
            total: 2,
            contacts: [
              {
                id: 'a1',
                name: 'Carlos',
                emails: [{ email: 'carlos@cliente.com' }],
                phones: [{ phone: '1299' }],
              },
              { id: 'a2', name: 'Carla', emails: [{ email: 'carla@cliente.com' }], phones: [] },
            ],
          });
        case 'rest': {
          // Bitrix24: /rest/1/codigo/crm.contact.list.json
          if (!rec.path.startsWith('/rest/1/abc123/'))
            return json(res, 401, {
              error: 'invalid_credentials',
              error_description: 'Invalid request credentials',
            });
          const body = JSON.parse(rec.body || '{}') as { filter: Record<string, string> };
          const rows =
            body.filter.EMAIL === 'bia@cliente.com' || body.filter['%NAME'] === 'Bia'
              ? [
                  {
                    ID: '33',
                    NAME: 'Bia',
                    LAST_NAME: 'Ramos',
                    EMAIL: [{ VALUE: 'bia@cliente.com', VALUE_TYPE: 'WORK' }],
                    PHONE: [{ VALUE: '+5512977776666' }],
                  },
                ]
              : [];
          return json(res, 200, { result: rows, total: rows.length });
        }
        case 'imob1': {
          // POST /v1/app/account/login { login, password, manterLogin, origin }
          if (sub.path !== '/v1/app/account/login' || rec.method !== 'POST') return json(res, 404, {});
          const body = JSON.parse(rec.body) as Record<string, unknown>;
          if (body.manterLogin !== true || body.origin !== 'API')
            return json(res, 400, { message: 'Requisição inválida.' });
          // Formatos de resposta que o ImobiBrasil pode usar (o retorno do login não é documentado).
          if (body.password === 'senha-do-crm') {
            if (body.login === 'resultset@imob')
              return json(res, 200, {
                status: true,
                resultSet: { usuario: { nome: 'Adm' }, accessToken: IMOB_TOKEN },
              });
            if (body.login === 'texto@imob') return json(res, 200, { status: true, resultSet: IMOB_TOKEN });
            if (body.login === 'cabecalho@imob') {
              res.setHeader('X-Authorization', `Bearer ${IMOB_TOKEN}`);
              return json(res, 200, { status: true, resultSet: { logado: true } });
            }
            if (body.login === 'estranho@imob')
              return json(res, 200, { status: true, resultSet: { idUsuario: 7, nome: 'Adm', hash: 'abc' } });
          }
          if (body.login === 'falso@imob')
            return json(res, 200, { status: false, message: 'Usuário ou senha incorretos.' });
          if (body.login !== 'admin@imob' || body.password !== 'senha-do-crm')
            return json(res, 401, { message: 'Login ou senha inválidos.' });
          return json(res, 200, { status: true, data: { token: IMOB_TOKEN } });
        }
        case 'imobapi1': {
          // Conta que fica no servidor 1: só ele aceita este token.
          if (rec.headers['x-authorization'] !== `Bearer ${IMOB_TOKEN_S1}`)
            return json(res, 401, { message: 'Token inválido.' });
          return json(res, 200, { status: true });
        }
        case 'imob2': {
          if (rec.headers['x-authorization'] !== `Bearer ${IMOB_TOKEN}`)
            return json(res, 401, { status: false, resultSet: 'Você não tem permissão' });
          return imobibrasilApi2(sub, res);
        }
        case 'leads': {
          if (rec.headers.token !== 'tok-lead')
            return json(res, 400, { status: false, errors: ['Token inválido.'] });
          const body = JSON.parse(rec.body) as { nome?: string };
          if (!body.nome) return json(res, 400, { status: false, errors: ['Informe o nome do contato.'] });
          return json(res, 200, { status: true, data: 'Lead Inserido com sucesso.' });
        }
        case 'custom': {
          if (rec.headers['x-api-key'] !== 'segredo') return json(res, 403, {});
          if (sub.path === '/clientes') {
            const q = (rec.query.get('busca') ?? '').toLowerCase();
            const all = [
              {
                codigo: 1,
                nome: 'Paulo Reis',
                contato: { email: 'paulo@cliente.com', celular: '12 9 1111-2222' },
              },
            ];
            return json(res, 200, {
              dados: all.filter((c) => c.nome.toLowerCase().includes(q) || c.contato.email === q),
            });
          }
          if (sub.path === '/imoveis') {
            return json(res, 200, [
              {
                ref: 'T-1',
                titulo: 'Terreno 300 m²',
                preco: '150.000,00',
                local: { bairro: 'Centro', cidade: 'Jacareí' },
              },
              {
                ref: 'T-2',
                titulo: 'Terreno 500 m²',
                preco: '320.000,00',
                local: { bairro: 'Rio Comprido', cidade: 'Jacareí' },
              },
            ]);
          }
          return json(res, 404, {});
        }
        default:
          return json(res, 404, {});
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
