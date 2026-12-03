// @vitest-environment node
/**
 * Sprint 6: cargos com permissões checadas no servidor e trilha de auditoria (PLT-07); senhas de
 * e-mail no servidor com cifra de envelope e rotação da chave mestra (PLT-08).
 */
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Db } from '../../db/db.js';
import { createRequestHandler } from '../../http/app.js';
import type { ServerConfig } from '../../mail/config.js';
import { startTestServers, type TestServers } from '../../mail/__tests__/test-servers.js';
import {
  MissingKeyError,
  keyId,
  openEnvelope,
  openWithRing,
  rewrapEnvelope,
  sealEnvelope,
  sealWithKey,
  type Keyring,
} from '../crypto.js';
import { createMailAccounts, rotateKeys } from '../mail-accounts.js';
import { counterAt, totpAt } from '../totp.js';
import { AuthError, createAuthService, type AuthService, type SessionUser } from '../service.js';
import { testDb } from './pglite.js';

const LIGHT = { N: 1024, r: 8, p: 1, keylen: 64 } as const;
const IP = '203.0.113.9';
const ADMIN = {
  empresa: 'Exemplo',
  nome: 'Paula Admin',
  usuario: 'paula',
  senha: 'cavalo azul bateria grampo',
};

let db: Db;
let auth: AuthService;
let ring: Keyring;

beforeEach(async () => {
  ({ db } = await testDb());
  ring = { current: randomBytes(32), previous: [] };
  auth = createAuthService(db, { masterKey: ring.current, keyring: ring, passwordParams: LIGHT });
});
afterEach(() => db.close());

const code = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AuthError) return e.code;
    throw e;
  }
  return 'OK';
};

async function admin() {
  const { token } = await auth.setup(ADMIN, IP);
  return (await auth.session(token))!;
}

/** Cadastra e faz o primeiro acesso (cria a senha definitiva). */
async function person(by: SessionUser, usuario: string, cargo: 'admin' | 'gestor' | 'corretor' | 'auditor') {
  const { senhaTemporaria } = await auth.createUser(by, { nome: `Pessoa ${usuario}`, usuario, cargo }, IP);
  const { token } = await auth.login({ usuario, senha: senhaTemporaria }, IP);
  await auth.firstPassword((await auth.session(token))!, `frase longa de ${usuario} 42`, IP);
  return { token, user: (await auth.session(token))! };
}

describe('cifra de envelope e rotação da chave mestra (PLT-08)', () => {
  it('cada segredo tem a própria chave de dados; o contexto amarra ao dono', () => {
    const a = sealEnvelope(ring, 'senha-do-email', 'conta-email:1:u1');
    const b = sealEnvelope(ring, 'senha-do-email', 'conta-email:1:u1');
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
    expect(a.wrappedKey.equals(b.wrappedKey)).toBe(false);
    expect(a.keyId).toBe(keyId(ring.current));
    expect(openEnvelope(ring, a, 'conta-email:1:u1')).toBe('senha-do-email');
    expect(() => openEnvelope(ring, a, 'conta-email:1:u2')).toThrow();
    expect(a.ciphertext.toString('latin1')).not.toContain('senha-do-email');
  });

  it('rotação: a chave nova abre depois de recifrar; sem a antiga configurada, avisa', () => {
    const env = sealEnvelope(ring, 'segredo', 'ctx');
    const next: Keyring = { current: randomBytes(32), previous: [ring.current] };
    expect(openEnvelope(next, env, 'ctx')).toBe('segredo'); // abre com a anterior
    const rotated = rewrapEnvelope(next, env, 'ctx');
    expect(rotated.keyId).toBe(keyId(next.current));
    expect(rotated.ciphertext.equals(env.ciphertext)).toBe(true); // o dado não muda
    expect(openEnvelope({ current: next.current, previous: [] }, rotated, 'ctx')).toBe('segredo');
    expect(() => openEnvelope({ current: next.current, previous: [] }, env, 'ctx')).toThrow(MissingKeyError);
  });
});

describe('cargos com permissões no servidor (PLT-07)', () => {
  it('gestor cadastra corretor e auditor, mas não administrador nem gestor', async () => {
    const a = await admin();
    const { user: gestor } = await person(a, 'gil', 'gestor');
    expect(
      await code(() => auth.createUser(gestor, { nome: 'C', usuario: 'cora', cargo: 'corretor' }, IP)),
    ).toBe('OK');
    expect(
      await code(() => auth.createUser(gestor, { nome: 'A', usuario: 'audi', cargo: 'auditor' }, IP)),
    ).toBe('OK');
    expect(
      await code(() => auth.createUser(gestor, { nome: 'X', usuario: 'xadm', cargo: 'admin' }, IP)),
    ).toBe('PROIBIDO');
    expect(
      await code(() => auth.createUser(gestor, { nome: 'Y', usuario: 'ygest', cargo: 'gestor' }, IP)),
    ).toBe('PROIBIDO');
    // e não mexe no administrador
    expect(await code(() => auth.resetPassword(gestor, a.id, IP))).toBe('PROIBIDO');
    expect(await code(() => auth.setActive(gestor, a.id, false, IP))).toBe('PROIBIDO');
    expect((await auth.listUsers(gestor)).length).toBe(4);
  });

  it('corretor e auditor não veem a equipe; auditor vê a trilha; corretor não', async () => {
    const a = await admin();
    const { user: corretor } = await person(a, 'rui', 'corretor');
    const { user: auditor } = await person(a, 'lia', 'auditor');
    expect(await code(() => auth.listUsers(corretor))).toBe('PROIBIDO');
    expect(await code(() => auth.listUsers(auditor))).toBe('PROIBIDO');
    expect(await code(() => auth.listAudit(corretor, {}, IP))).toBe('PROIBIDO');
    const trail = await auth.listAudit(auditor, {}, IP);
    expect(trail.map((t) => t.acao)).toContain('pessoa.cadastrada');
    expect(trail[0]).toMatchObject({ pessoa: expect.any(String), quando: expect.any(Number) });
    // quem consultou a trilha também fica registrado
    const again = await auth.listAudit(a, { acao: 'auditoria' }, IP);
    expect(again[0]).toMatchObject({ acao: 'auditoria.consultada', pessoa: 'Pessoa lia' });
  });

  it('administrador muda cargos (vale na hora); não muda o próprio', async () => {
    const a = await admin();
    const { token, user: rui } = await person(a, 'rui', 'corretor');
    await auth.setRole(a, rui.id, 'auditor', IP);
    expect((await auth.session(token))!.cargo).toBe('auditor');
    expect(await code(() => auth.setRole(a, a.id, 'corretor', IP))).toBe('PROIBIDO');
    const { user: gestor } = await person(a, 'gil', 'gestor');
    expect(await code(() => auth.setRole(gestor, rui.id, 'corretor', IP))).toBe('PROIBIDO');
    const changed = await auth.listAudit(a, { acao: 'pessoa.cargo' }, IP);
    expect(changed[0]).toMatchObject({ detalhes: { de: 'corretor', para: 'auditor' }, alvo: 'Pessoa rui' });
  });
});

describe('contas de e-mail no servidor (PLT-08)', () => {
  const conta = {
    rotulo: 'Contato',
    email: 'contato@imobiliaria.test',
    imap: { host: 'mail.imobiliaria.test', port: 993, secure: true, user: 'contato@imobiliaria.test' },
    smtp: { host: 'mail.imobiliaria.test', port: 465, secure: true, user: 'contato@imobiliaria.test' },
  };

  it('guarda cifrada, nunca devolve a senha na lista e só a dona usa', async () => {
    const a = await admin();
    const contas = createMailAccounts(auth);
    const { id } = await contas.save(a, { ...conta, password: 'senha-do-email-123' }, IP);
    const list = await contas.list(a);
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain('senha-do-email-123');
    expect((await contas.connection(a, id)).password).toBe('senha-do-email-123');

    const { rows } = await db.asOwner.query<{ dump: string }>(
      `SELECT encode(senha_cifrada, 'escape') || encode(chave_dados_cifrada, 'escape') AS dump FROM contas_email`,
    );
    expect(rows[0]!.dump).not.toContain('senha-do-email-123');

    // outra pessoa da mesma empresa não acessa
    const { user: rui } = await person(a, 'rui', 'corretor');
    expect(await code(() => contas.connection(rui, id))).toBe('NAO_ENCONTRADO');
    expect(await contas.list(rui)).toEqual([]);
    // editar sem senha mantém a guardada; mudar o servidor sem a senha é recusado
    await contas.save(a, { ...conta, id, rotulo: 'Contato 2' }, IP);
    expect(
      await code(() =>
        contas.save(a, { ...conta, id, imap: { ...conta.imap, host: 'atacante.example' } }, IP),
      ),
    ).toBe('INVALIDO');
    expect((await contas.connection(a, id)).password).toBe('senha-do-email-123');
    await contas.remove(a, id, IP);
    expect(await contas.list(a)).toEqual([]);
    const trail = (await auth.listAudit(a, { acao: 'conta_email' }, IP)).map((t) => t.acao);
    expect(trail).toEqual(['conta_email.desconectada', 'conta_email.alterada', 'conta_email.conectada']);
  });

  it('rotação recifra contas e segundo fator; depois a chave antiga não é mais necessária', async () => {
    const a = await admin();
    const contas = createMailAccounts(auth);
    const { id } = await contas.save(a, { ...conta, password: 'senha-antiga-xyz' }, IP);
    const { secret } = await auth.totpStart(a);
    await auth.totpConfirm(a, totpAt(secret, counterAt(Date.now())), IP);

    const next: Keyring = { current: randomBytes(32), previous: [ring.current] };
    const totals = await db.ownerTx((q) =>
      rotateKeys(q, next, {
        rewrapTotp: (sealed, userId) =>
          sealWithKey(next.current, openWithRing(next, sealed, `totp:${userId}`), `totp:${userId}`),
      }),
    );
    expect(totals).toEqual({ contas: 1, segundoFator: 1 });

    // Só com a chave nova: a senha abre e o login com segundo fator continua valendo.
    const onlyNew: Keyring = { current: next.current, previous: [] };
    const auth2 = createAuthService(db, {
      masterKey: onlyNew.current,
      keyring: onlyNew,
      passwordParams: LIGHT,
    });
    expect((await createMailAccounts(auth2).connection(a, id)).password).toBe('senha-antiga-xyz');
    // O próximo passo de 30 s: sempre novo (o código da ativação não pode ser reusado) e dentro da
    // tolerância de 1 passo. (Somar 31 s ao relógio podia cair 2 passos à frente e falhar às vezes.)
    const next30s = counterAt(Date.now()) + 1;
    expect(
      await code(() =>
        auth2.login({ usuario: 'paula', senha: ADMIN.senha, codigo: totpAt(secret, next30s) }, IP),
      ),
    ).toBe('OK'); // o segredo do segundo fator abre com a chave nova
  });
});

describe('pela API HTTP', () => {
  let servers: TestServers;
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
    servers = await startTestServers();
  });
  afterAll(() => servers.close());

  beforeEach(async () => {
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

  const post = (path: string, body: unknown, cookie?: string) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
  const cookieOf = (token: string) => `__Host-inspetor_sessao=${token}`;

  it('usa a conta guardada pelo id: servidor e senha vêm do cofre, não do pedido; abrir fica na trilha', async () => {
    const a = await admin();
    const { token } = await auth.login({ usuario: 'paula', senha: ADMIN.senha }, IP);
    const saved = (await (
      await post(
        '/api/auth/conta-email-salvar',
        {
          rotulo: 'Contato',
          email: 'contato@imobiliaria.test',
          imap: { host: 'localhost', port: servers.imapPort, secure: false, user: 'testuser' },
          smtp: { host: 'localhost', port: servers.smtpPort, secure: false, user: 'testuser' },
          password: 'testpass',
        },
        cookieOf(token),
      )
    ).json()) as { data: { id: string } };
    const id = saved.data.id;

    // o pedido tenta apontar para outro servidor: é ignorado, vale o guardado
    const r = await post(
      '/api/mail/fetch',
      { account: { contaServidor: id, imap: { host: 'atacante.example' } }, mailbox: 'INBOX', uids: [1, 2] },
      cookieOf(token),
    );
    const body = (await r.json()) as { ok: boolean; data: { messages: unknown[] } };
    expect(r.status).toBe(200);
    expect(body.data.messages).toHaveLength(2);
    const trail = await auth.listAudit(a, { acao: 'email' }, IP);
    expect(trail[0]).toMatchObject({ acao: 'email.aberto', detalhes: { pasta: 'INBOX', mensagens: 2 } });
    expect(JSON.stringify(trail)).not.toContain('Pedido entregue'); // nunca o assunto

    // a lista para o navegador não tem senha
    const list = await (await post('/api/auth/contas-email', {}, cookieOf(token))).text();
    expect(list).not.toContain('testpass');
  });

  it('auditor não envia: o servidor recusa e registra a tentativa', async () => {
    const a = await admin();
    const { token } = await person(a, 'lia', 'auditor');
    const r = await post(
      '/api/mail/send',
      {
        account: { contaServidor: '00000000-0000-4000-8000-000000000000' },
        message: { to: ['x@y.com'], subject: 'a', text: 'b' },
      },
      cookieOf(token),
    );
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: { message: string } }).error.message).toContain('auditor');
    const trail = await auth.listAudit(a, { acao: 'acesso.negado' }, IP);
    expect(trail[0]).toMatchObject({ pessoa: 'Pessoa lia', detalhes: { rota: 'mail/send' } });
    // cadastrar cliente no CRM também é gravação
    expect((await post('/api/crm/lead', {}, cookieOf(token))).status).toBe(403);
  });

  it('a sessão informa as permissões do cargo para a tela', async () => {
    const a = await admin();
    const { token } = await person(a, 'rui', 'corretor');
    const status = (await (
      await fetch(`${base}/api/auth/status`, { headers: { cookie: cookieOf(token) } })
    ).json()) as { data: { user: { permissoes: string[] } } };
    expect(status.data.user.permissoes).toContain('email.enviar');
    expect(status.data.user.permissoes).not.toContain('equipe.ver');
    expect(status.data.user.permissoes).not.toContain('auditoria.ver');
  });
});
