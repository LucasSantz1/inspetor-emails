// @vitest-environment node
/**
 * Sprint 7 · INT-05: o administrador configura o CRM uma vez e a equipe toda usa, sem ver as
 * chaves. Chaves em cifra de envelope; o cargo decide quem configura; tudo na trilha.
 */
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Db } from '../../db/db.js';
import { createRequestHandler } from '../../http/app.js';
import type { ServerConfig } from '../../mail/config.js';
import type { Keyring } from '../crypto.js';
import { createCrmIntegrations, rotateIntegrationKeys } from '../crm-integrations.js';
import { AuthError, createAuthService, type AuthService, type SessionUser } from '../service.js';
import { testDb } from './pglite.js';

const LIGHT = { N: 1024, r: 8, p: 1, keylen: 64 } as const;
const IP = '203.0.113.9';
const TOKEN = 'Bearer token-secreto-do-crm-123';

let db: Db;
let auth: AuthService;
let ring: Keyring;

beforeEach(async () => {
  ({ db } = await testDb());
  ring = { current: randomBytes(32), previous: [] };
  auth = createAuthService(db, { masterKey: ring.current, keyring: ring, passwordParams: LIGHT });
});
afterEach(() => db.close());

async function admin() {
  const { token } = await auth.setup(
    { empresa: 'Exemplo', nome: 'Paula Admin', usuario: 'paula', senha: 'cavalo azul bateria grampo' },
    IP,
  );
  return { token, user: (await auth.session(token))! };
}

async function person(by: SessionUser, usuario: string, cargo: 'gestor' | 'corretor' | 'auditor') {
  const { senhaTemporaria } = await auth.createUser(by, { nome: `Pessoa ${usuario}`, usuario, cargo }, IP);
  const { token } = await auth.login({ usuario, senha: senhaTemporaria }, IP);
  await auth.firstPassword((await auth.session(token))!, `frase longa de ${usuario} 42`, IP);
  return { token, user: (await auth.session(token))! };
}

const errorCode = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return 'OK';
  } catch (e) {
    if (e instanceof AuthError) return e.code;
    throw e;
  }
};

const custom = (contactsUrl: string) => ({
  provider: 'custom',
  label: 'CRM da matriz',
  settings: { name: 'CRM da matriz', contactsUrl, headerName: 'Authorization', ignorado: 'x' },
  secrets: { headerValue: TOKEN },
});

describe('CRM da empresa (INT-05)', () => {
  it('administrador configura; a equipe vê a lista sem as chaves e usa pelo id', async () => {
    const a = await admin();
    const crm = createCrmIntegrations(auth);
    const saved = await crm.save(a.user, custom('https://crm.example/clientes?q={q}'), IP);
    expect(saved.secretKeys).toEqual(['headerValue']);
    expect(saved.settings).not.toHaveProperty('ignorado'); // só os campos do catálogo

    const rui = await person(a.user, 'rui', 'corretor');
    const list = await crm.list(rui.user);
    expect(JSON.stringify(list)).not.toContain('token-secreto');
    expect(list[0]).toMatchObject({
      provider: 'custom',
      label: 'CRM da matriz',
      secretKeys: ['headerValue'],
    });

    const conn = await crm.connection(rui.user, { provider: 'x', integracaoServidor: saved.id });
    expect(conn).toMatchObject({ provider: 'custom', secrets: { headerValue: TOKEN } });

    // No banco, o token não aparece em texto.
    const { rows } = await db.asOwner.query<Record<string, unknown>>('SELECT * FROM integracoes_crm');
    expect(JSON.stringify(rows)).not.toContain('token-secreto');
  });

  it('administrador e gestor configuram; corretor só usa; ver a chave fica na trilha', async () => {
    const a = await admin();
    const crm = createCrmIntegrations(auth);
    const saved = await crm.save(a.user, custom('https://crm.example/c?q={q}'), IP);
    const gestor = await person(a.user, 'gil', 'gestor');
    const rui = await person(a.user, 'rui', 'corretor');

    expect(await errorCode(() => crm.save(rui.user, custom('https://x.example/{q}'), IP))).toBe('PROIBIDO');
    // Gestor coordena a equipe: também conecta o CRM da empresa (como na 0.19).
    const doGestor = await crm.save(gestor.user, custom('https://crm.example/gestor?q={q}'), IP);
    expect(await crm.reveal(gestor.user, doGestor.id, 'headerValue', IP)).toBe(TOKEN);
    expect(await errorCode(() => crm.remove(rui.user, saved.id, IP))).toBe('PROIBIDO');
    expect(await errorCode(() => crm.reveal(rui.user, saved.id, 'headerValue', IP))).toBe('PROIBIDO');
    // Quem só usa não aponta a chave guardada para outro endereço.
    expect(
      await errorCode(() =>
        crm.connection(rui.user, {
          provider: 'custom',
          integracaoServidor: saved.id,
          settings: { contactsUrl: 'https://atacante.example/{q}' },
        }),
      ),
    ).toBe('PROIBIDO');

    // O administrador testa com um campo novo: o segredo em branco vem do guardado.
    const test = await crm.connection(a.user, {
      provider: 'custom',
      integracaoServidor: saved.id,
      settings: { contactsUrl: 'https://crm.example/novo?q={q}', headerName: 'Authorization' },
      secrets: {},
    });
    expect(test).toMatchObject({
      settings: { contactsUrl: 'https://crm.example/novo?q={q}' },
      secrets: { headerValue: TOKEN },
    });

    expect(await crm.reveal(a.user, saved.id, 'headerValue', IP)).toBe(TOKEN);
    const trail = await auth.listAudit(a.user, { acao: 'crm' }, IP);
    expect(trail.map((t) => t.acao)).toEqual(
      expect.arrayContaining(['crm.integracao_criada', 'crm.chave_exibida']),
    );
    expect(JSON.stringify(trail)).not.toContain('token-secreto');
  });

  it('token do ImobiBrasil renovado no uso de um corretor fica guardado na empresa, cifrado e na trilha', async () => {
    const a = await admin();
    const rui = await person(a.user, 'rui', 'corretor');
    const crm = createCrmIntegrations(auth);
    const saved = await crm.save(
      a.user,
      {
        provider: 'imobibrasil',
        label: 'ImobiBrasil',
        settings: { apiLogin: 'admin@imob', apiServer: '1', apiTokenExp: '1000' },
        secrets: { apiToken: 'token-velho', apiPassword: 'senha-do-crm' },
      },
      IP,
    );
    expect(saved.secretKeys).toEqual(['apiPassword', 'apiToken']);
    await crm.storeRenewedToken(rui.user, saved.id, { apiToken: 'token-novo', apiTokenExp: '2000' }, IP);

    expect(await crm.reveal(a.user, saved.id, 'apiToken', IP)).toBe('token-novo');
    expect(await crm.reveal(a.user, saved.id, 'apiPassword', IP)).toBe('senha-do-crm');
    const conn = await crm.connection(rui.user, { provider: 'imobibrasil', integracaoServidor: saved.id });
    expect(conn.settings?.apiTokenExp).toBe('2000');
    expect(conn.secrets?.apiToken).toBe('token-novo');
    const { rows } = await db.asOwner.query<Record<string, unknown>>('SELECT * FROM integracoes_crm');
    expect(JSON.stringify(rows)).not.toContain('token-novo');
    const trail = await auth.listAudit(a.user, { acao: 'crm' }, IP);
    expect(trail.map((t) => t.acao)).toContain('crm.token_renovado');
  });

  it('trocar e apagar chaves; manter as guardadas quando o campo vem vazio', async () => {
    const a = await admin();
    const crm = createCrmIntegrations(auth);
    const saved = await crm.save(a.user, custom('https://crm.example/c?q={q}'), IP);
    const renamed = await crm.save(
      a.user,
      { ...custom('https://crm.example/c?q={q}'), id: saved.id, label: 'Matriz', secrets: {} },
      IP,
    );
    expect(renamed.label).toBe('Matriz');
    expect(await crm.reveal(a.user, saved.id, 'headerValue', IP)).toBe(TOKEN);
    const cleared = await crm.save(
      a.user,
      { ...custom('https://crm.example/c?q={q}'), id: saved.id, secrets: {}, clearSecrets: ['headerValue'] },
      IP,
    );
    expect(cleared.secretKeys).toEqual([]);
    expect(
      await errorCode(() =>
        crm.save(a.user, { ...custom('https://x/{q}'), id: saved.id, provider: 'vista' }, IP),
      ),
    ).toBe('INVALIDO');
  });

  it('a cifra amarra a chave à empresa e a rotação recifra sem perder nada', async () => {
    const a = await admin();
    const crm = createCrmIntegrations(auth);
    const saved = await crm.save(a.user, custom('https://crm.example/c?q={q}'), IP);

    // Linha copiada para outra empresa não abre.
    const { rows: e } = await db.asOwner.query<{ id: string }>(
      `INSERT INTO empresas (nome) VALUES ('Outra') RETURNING id`,
    );
    await db.asOwner.query(
      `INSERT INTO integracoes_crm (id, empresa_id, provedor, rotulo, configuracao, chaves, segredos_cifrados,
         chave_dados_cifrada, chave_id)
       SELECT gen_random_uuid(), $1, provedor, rotulo, configuracao, chaves, segredos_cifrados, chave_dados_cifrada, chave_id
         FROM integracoes_crm WHERE id = $2`,
      [e[0]!.id, saved.id],
    );
    const { rows: copy } = await db.asOwner.query<{ id: string }>(
      'SELECT id FROM integracoes_crm WHERE empresa_id = $1',
      [e[0]!.id],
    );
    const intruder = { ...a.user, empresaId: e[0]!.id };
    await expect(
      crm.connection(intruder, { provider: 'custom', integracaoServidor: copy[0]!.id }),
    ).rejects.toThrow();
    // E a RLS esconde a integração de uma empresa da outra.
    expect(await crm.list(intruder)).toHaveLength(1);

    // Rotação: chave nova, a antiga como anterior.
    const next: Keyring = { current: randomBytes(32), previous: [ring.current] };
    const totals = await db.ownerTx((q) => rotateIntegrationKeys(q, next));
    expect(totals).toEqual({ recifradas: 1, ilegiveis: 1 }); // a cópia adulterada não abre
    const rotated = createCrmIntegrations(
      createAuthService(db, {
        masterKey: next.current,
        keyring: { current: next.current, previous: [] },
        passwordParams: LIGHT,
      }),
    );
    expect(await rotated.reveal(a.user, saved.id, 'headerValue', IP)).toBe(TOKEN);
  });
});

describe('INT-05 pela API HTTP', () => {
  let crmServer: Server;
  let crmUrl: string;
  let seenAuth: string[] = [];
  let server: Server;
  let base: string;
  const mail: ServerConfig = {
    accessCode: 'codigo-da-instalacao-123',
    requireAccessCode: true,
    allowedHosts: [],
    allowPrivateHosts: true,
    crmAllowedHosts: [],
  };

  beforeAll(async () => {
    crmServer = createServer((req: IncomingMessage, res) => {
      seenAuth.push(String(req.headers.authorization ?? ''));
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify([{ name: 'Maria Cliente', email: 'maria@cliente.test', phone: '11 99999-0000' }]),
      );
    });
    await new Promise<void>((r) => crmServer.listen(0, '127.0.0.1', r));
    crmUrl = `http://127.0.0.1:${(crmServer.address() as AddressInfo).port}/clientes?q={q}`;
  });
  afterAll(() => new Promise<void>((r) => crmServer.close(() => r())));

  beforeEach(async () => {
    seenAuth = [];
    const handler = createRequestHandler({
      http: {
        port: 0,
        host: '127.0.0.1',
        staticDir: '/nao-existe',
        trustProxy: false,
        rateLimitPerMinute: 1000,
        maxBodyBytes: 1024 * 1024,
        production: true,
      },
      mail,
      serveSite: false,
      auth,
    });
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const post = (path: string, body: unknown, token: string) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `__Host-inspetor_sessao=${token}` },
      body: JSON.stringify(body),
    });

  it('corretor busca o cliente com a chave da empresa, sem nunca recebê-la', async () => {
    const a = await admin();
    const saved = (await (await post('/api/auth/integracao-crm-salvar', custom(crmUrl), a.token)).json()) as {
      data: { id: string };
    };
    const rui = await person(a.user, 'rui', 'corretor');

    const list = await (await post('/api/auth/integracoes-crm', {}, rui.token)).text();
    expect(list).toContain('CRM da matriz');
    expect(list).not.toContain('token-secreto');

    const r = await post(
      '/api/crm/contacts',
      { connection: { provider: 'custom', integracaoServidor: saved.data.id }, query: 'maria' },
      rui.token,
    );
    const body = (await r.json()) as { ok: boolean; data: { contacts: { name: string }[] } };
    expect(r.status).toBe(200);
    expect(body.data.contacts[0]!.name).toBe('Maria Cliente');
    expect(seenAuth).toEqual([TOKEN]);

    // Corretor não troca o endereço para onde a chave vai.
    const evil = await post(
      '/api/crm/contacts',
      {
        connection: {
          provider: 'custom',
          integracaoServidor: saved.data.id,
          settings: { contactsUrl: 'http://127.0.0.1:1/roubar?q={q}' },
        },
        query: 'maria',
      },
      rui.token,
    );
    expect(evil.status).toBe(403);
    expect(
      (await post('/api/auth/integracao-crm-chave', { id: saved.data.id, campo: 'headerValue' }, rui.token))
        .status,
    ).toBe(403);
  });
});
