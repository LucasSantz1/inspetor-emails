// @vitest-environment node
/**
 * Login da equipe (PLT-05) e cadastro pelo administrador (PLT-06) contra um PostgreSQL embutido
 * (PGlite), com as mesmas migrações da produção e Row-Level Security de verdade.
 */
import { randomBytes } from 'node:crypto';
import type { Db } from '../../db/db.js';
import { counterAt, totpAt } from '../totp.js';
import { AuthError, createAuthService, type AuthService, type SessionUser } from '../service.js';
import { testDb } from './pglite.js';

const LIGHT = { N: 1024, r: 8, p: 1, keylen: 64 } as const;
const IP = '203.0.113.7';
const ADMIN = {
  empresa: 'Imobiliária Exemplo',
  nome: 'Paula Gestora',
  usuario: 'paula',
  senha: 'cavalo azul bateria grampo',
};

let clock = Date.parse('2026-10-19T12:00:00Z');
const now = () => clock;
let db: Db;
let auth: AuthService;

beforeEach(async () => {
  clock = Date.parse('2026-10-19T12:00:00Z');
  ({ db } = await testDb());
  auth = createAuthService(db, { masterKey: randomBytes(32), now, passwordParams: LIGHT });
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

async function setupAdmin() {
  const { token } = await auth.setup(ADMIN, IP);
  return (await auth.session(token))!;
}

describe('primeiro acesso e login', () => {
  it('cria a empresa e o administrador uma vez só', async () => {
    expect(await auth.needsSetup()).toBe(true);
    const admin = await setupAdmin();
    expect(admin).toMatchObject({
      nome: 'Paula Gestora',
      cargo: 'admin',
      empresaNome: 'Imobiliária Exemplo',
    });
    expect(await auth.needsSetup()).toBe(false);
    expect(await code(() => auth.setup({ ...ADMIN, usuario: 'outra' }, IP))).toBe('JA_CONFIGURADO');
  });

  it('recusa senha fraca, comum ou com o próprio nome', async () => {
    expect(await code(() => auth.setup({ ...ADMIN, senha: 'curta' }, IP))).toBe('SENHA_FRACA');
    expect(await code(() => auth.setup({ ...ADMIN, senha: 'imobiliaria123' }, IP))).toBe('SENHA_FRACA');
    expect(await code(() => auth.setup({ ...ADMIN, senha: 'paula-gestora-2026' }, IP))).toBe('SENHA_FRACA');
  });

  it('senha errada não diz se o usuário existe; 5 erros bloqueiam o usuário por 15 minutos', async () => {
    await setupAdmin();
    expect(await code(() => auth.login({ usuario: ADMIN.usuario, senha: 'errada errada errada' }, IP))).toBe(
      'CREDENCIAIS',
    );
    expect(await code(() => auth.login({ usuario: 'ninguem', senha: 'x' }, IP))).toBe('CREDENCIAIS');
    for (let i = 0; i < 4; i++)
      await code(() => auth.login({ usuario: ADMIN.usuario, senha: 'errada' }, '198.51.100.1'));
    expect(await code(() => auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha }, '198.51.100.2'))).toBe(
      'BLOQUEADO',
    );
    clock += 16 * 60_000;
    expect(await code(() => auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha }, IP))).toBe('OK');
  });

  it('usuário com maiúsculas e espaços entra igual', async () => {
    await setupAdmin();
    const { token } = await auth.login({ usuario: '  Paula ', senha: ADMIN.senha }, IP);
    expect((await auth.session(token))?.usuario).toBe(ADMIN.usuario);
  });

  it('usuário do primeiro acesso precisa ser simples (sem espaço nem acento)', async () => {
    expect(await code(() => auth.setup({ ...ADMIN, usuario: 'paula gestora' }, IP))).toBe('INVALIDO');
    expect(await code(() => auth.setup({ ...ADMIN, usuario: 'joão' }, IP))).toBe('INVALIDO');
    expect(await code(() => auth.setup({ ...ADMIN, usuario: 'pa' }, IP))).toBe('INVALIDO');
  });

  it('sessão expira por inatividade (8 h) e pelo tempo máximo (7 dias); sair encerra', async () => {
    await setupAdmin();
    const { token } = await auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha }, IP);
    clock += 7 * 3600_000;
    expect(await auth.session(token)).not.toBeNull(); // renova a inatividade
    clock += 7 * 3600_000;
    expect(await auth.session(token)).not.toBeNull();
    clock += 9 * 3600_000;
    expect(await auth.session(token)).toBeNull();

    const second = await auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha }, IP);
    for (let i = 0; i < 30; i++) {
      clock += 6 * 3600_000; // usa a cada 6 h, mas…
      const s = await auth.session(second.token);
      if (!s) break;
    }
    expect(await auth.session(second.token)).toBeNull(); // …7 dias é o máximo

    const third = await auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha }, IP);
    await auth.logout((await auth.session(third.token))!, IP);
    expect(await auth.session(third.token)).toBeNull();
  });

  it('o banco guarda só o resumo do token e a senha com scrypt', async () => {
    await setupAdmin();
    const { token } = await auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha }, IP);
    const { rows } = await db.asOwner.query<{ dump: string }>(
      `SELECT (SELECT string_agg(encode(token_hash, 'hex'), ',') FROM sessoes) || (SELECT string_agg(senha_hash, ',') FROM usuarios) AS dump`,
    );
    expect(rows[0]!.dump).not.toContain(token);
    expect(rows[0]!.dump).not.toContain(ADMIN.senha);
    expect(rows[0]!.dump).toContain('scrypt$');
  });
});

describe('segundo fator (TOTP)', () => {
  it('ativa com código do aplicativo, exige no login, não aceita repetir e aceita código de recuperação uma vez', async () => {
    const admin = await setupAdmin();
    const { secret, uri } = await auth.totpStart(admin);
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(await code(() => auth.totpConfirm(admin, '000000', IP))).toBe('SEGUNDO_FATOR');
    const { recoveryCodes } = await auth.totpConfirm(admin, totpAt(secret, counterAt(clock)), IP);
    expect(recoveryCodes).toHaveLength(8);

    expect(await code(() => auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha }, IP))).toBe(
      'SEGUNDO_FATOR',
    );
    clock += 30_000;
    const fresh = totpAt(secret, counterAt(clock));
    expect(
      await code(() => auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha, codigo: fresh }, IP)),
    ).toBe('OK');
    expect(
      await code(() => auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha, codigo: fresh }, IP)),
    ).toBe('SEGUNDO_FATOR');
    expect(
      await code(() =>
        auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha, codigo: recoveryCodes[0] }, IP),
      ),
    ).toBe('OK');
    expect(
      await code(() =>
        auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha, codigo: recoveryCodes[0] }, IP),
      ),
    ).toBe('SEGUNDO_FATOR');
  });

  it('o segredo fica cifrado no banco', async () => {
    const admin = await setupAdmin();
    const { secret } = await auth.totpStart(admin);
    await auth.totpConfirm(admin, totpAt(secret, counterAt(clock)), IP);
    const { rows } = await db.asOwner.query<{ t: string }>(
      `SELECT encode(totp_cifrado, 'escape') AS t FROM usuarios`,
    );
    expect(rows[0]!.t).not.toContain(secret);
  });
});

describe('equipe: o administrador cadastra (PLT-06)', () => {
  async function addRui(admin: SessionUser, extra: { email?: string } = {}) {
    return auth.createUser(admin, { nome: 'Rui Corretor', usuario: 'rui', cargo: 'corretor', ...extra }, IP);
  }

  it('cadastro gera senha temporária; no primeiro acesso a pessoa cria a dela', async () => {
    const admin = await setupAdmin();
    const { senhaTemporaria, usuario } = await addRui(admin);
    expect(usuario).toBe('rui');
    expect(senhaTemporaria).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);

    const first = await auth.login({ usuario: 'rui', senha: senhaTemporaria }, IP);
    expect(first.trocarSenha).toBe(true);
    const rui = (await auth.session(first.token))!;
    expect(rui.trocarSenha).toBe(true);
    expect(await code(() => auth.firstPassword(rui, senhaTemporaria, IP))).toBe('SENHA_FRACA');
    expect(await code(() => auth.firstPassword(rui, 'rui corretor 2026 x', IP))).toBe('SENHA_FRACA');
    await auth.firstPassword(rui, 'janela verde café 42', IP);
    expect((await auth.session(first.token))!.trocarSenha).toBe(false);
    // a temporária não vale mais; a nova vale
    expect(await code(() => auth.login({ usuario: 'rui', senha: senhaTemporaria }, IP))).toBe('CREDENCIAIS');
    expect(await code(() => auth.login({ usuario: 'rui', senha: 'janela verde café 42' }, IP))).toBe('OK');
    // depois de criada, "senha inicial" não serve para trocar sem a atual
    const again = (await auth.session(first.token))!;
    expect(await code(() => auth.firstPassword(again, 'outra frase longa 77', IP))).toBe('PROIBIDO');
  });

  it('usuário e e-mail não se repetem; usuário com espaço é recusado', async () => {
    const admin = await setupAdmin();
    await addRui(admin, { email: 'rui@exemplo.com.br' });
    expect(await code(() => addRui(admin))).toBe('EM_USO');
    expect(
      await code(() =>
        auth.createUser(
          admin,
          { nome: 'Outro', usuario: 'outro', cargo: 'corretor', email: 'RUI@exemplo.com.br' },
          IP,
        ),
      ),
    ).toBe('EM_USO');
    expect(
      await code(() => auth.createUser(admin, { nome: 'Ana', usuario: 'ana souza', cargo: 'corretor' }, IP)),
    ).toBe('INVALIDO');
    // quem tem e-mail cadastrado também entra por ele
    const { senhaTemporaria } = await auth.resetPassword(
      admin,
      (await auth.listUsers(admin)).find((u) => u.usuario === 'rui')!.id,
      IP,
    );
    expect(await code(() => auth.login({ usuario: 'rui@exemplo.com.br', senha: senhaTemporaria }, IP))).toBe(
      'OK',
    );
  });

  it('esqueceu a senha: o administrador gera outra e as sessões da pessoa caem', async () => {
    const admin = await setupAdmin();
    const { senhaTemporaria } = await addRui(admin);
    const s1 = await auth.login({ usuario: 'rui', senha: senhaTemporaria }, IP);
    await auth.firstPassword((await auth.session(s1.token))!, 'janela verde café 42', IP);
    const ruiId = (await auth.session(s1.token))!.id;

    const reset = await auth.resetPassword(admin, ruiId, IP);
    expect(await auth.session(s1.token)).toBeNull();
    expect(await code(() => auth.login({ usuario: 'rui', senha: 'janela verde café 42' }, IP))).toBe(
      'CREDENCIAIS',
    );
    const s2 = await auth.login({ usuario: 'rui', senha: reset.senhaTemporaria }, IP);
    expect(s2.trocarSenha).toBe(true);
    expect(await code(() => auth.resetPassword(admin, admin.id, IP))).toBe('PROIBIDO');
  });

  it('perdeu o celular: o administrador remove as duas etapas', async () => {
    const admin = await setupAdmin();
    const { senhaTemporaria } = await addRui(admin);
    const s = await auth.login({ usuario: 'rui', senha: senhaTemporaria }, IP);
    let rui = (await auth.session(s.token))!;
    await auth.firstPassword(rui, 'janela verde café 42', IP);
    rui = (await auth.session(s.token))!;
    const { secret } = await auth.totpStart(rui);
    await auth.totpConfirm(rui, totpAt(secret, counterAt(clock)), IP);
    expect(await code(() => auth.login({ usuario: 'rui', senha: 'janela verde café 42' }, IP))).toBe(
      'SEGUNDO_FATOR',
    );
    await auth.resetTwoFactor(admin, rui.id, IP);
    expect(await code(() => auth.login({ usuario: 'rui', senha: 'janela verde café 42' }, IP))).toBe('OK');
  });

  it('só administrador cadastra, redefine e vê a equipe', async () => {
    const admin = await setupAdmin();
    const { senhaTemporaria } = await addRui(admin);
    const s = await auth.login({ usuario: 'rui', senha: senhaTemporaria }, IP);
    await auth.firstPassword((await auth.session(s.token))!, 'janela verde café 42', IP);
    const rui = (await auth.session(s.token))!;
    expect(await code(() => auth.createUser(rui, { nome: 'X', usuario: 'xavier', cargo: 'admin' }, IP))).toBe(
      'PROIBIDO',
    );
    expect(await code(() => auth.resetPassword(rui, admin.id, IP))).toBe('PROIBIDO');
    expect(await code(() => auth.resetTwoFactor(rui, admin.id, IP))).toBe('PROIBIDO');
    expect(await code(() => auth.listUsers(rui))).toBe('PROIBIDO');
    expect((await auth.listUsers(admin)).map((u) => [u.nome, u.aguardandoPrimeiroAcesso])).toEqual([
      ['Paula Gestora', false],
      ['Rui Corretor', false],
    ]);
  });

  it('desativar encerra as sessões na hora e impede novo login; reativar devolve o acesso', async () => {
    const admin = await setupAdmin();
    const { senhaTemporaria } = await addRui(admin);
    const { token } = await auth.login({ usuario: 'rui', senha: senhaTemporaria }, IP);
    const rui = (await auth.session(token))!;
    await auth.setActive(admin, rui.id, false, IP);
    expect(await auth.session(token)).toBeNull();
    expect(await code(() => auth.login({ usuario: 'rui', senha: senhaTemporaria }, IP))).toBe('CREDENCIAIS');
    await auth.setActive(admin, rui.id, true, IP);
    expect(await code(() => auth.login({ usuario: 'rui', senha: senhaTemporaria }, IP))).toBe('OK');
  });

  it('não dá para desativar a si mesmo nem o último administrador', async () => {
    const admin = await setupAdmin();
    expect(await code(() => auth.setActive(admin, admin.id, false, IP))).toBe('PROIBIDO');
  });

  it('trocar a senha derruba as outras sessões e mantém esta', async () => {
    await setupAdmin();
    const a = await auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha }, IP);
    const b = await auth.login({ usuario: ADMIN.usuario, senha: ADMIN.senha }, IP);
    const me = (await auth.session(a.token))!;
    expect(await code(() => auth.changePassword(me, 'errada', 'nova frase bem longa 99', IP))).toBe(
      'CREDENCIAIS',
    );
    await auth.changePassword(me, ADMIN.senha, 'nova frase bem longa 99', IP);
    expect(await auth.session(a.token)).not.toBeNull();
    expect(await auth.session(b.token)).toBeNull();
  });
});

describe('isolamento e trilha de auditoria', () => {
  it('a Row-Level Security não deixa uma empresa ver a outra, mesmo sem filtro no SQL', async () => {
    const admin = await setupAdmin();
    await db.ownerTx(async (q) => {
      const { rows } = await q.query<{ id: string }>(
        `INSERT INTO empresas (nome) VALUES ('Outra') RETURNING id`,
      );
      await q.query(
        `INSERT INTO usuarios (empresa_id, nome, usuario, senha_hash) VALUES ($1, 'Intruso', 'intruso', 'x')`,
        [rows[0]!.id],
      );
    });
    const seen = await db.forCompany(admin.empresaId, (q) =>
      q.query<{ nome: string }>('SELECT nome FROM usuarios'),
    );
    expect(seen.rows.map((r) => r.nome)).toEqual(['Paula Gestora']);
    expect((await auth.listUsers(admin)).map((u) => u.nome)).toEqual(['Paula Gestora']);
  });

  it('registra login, cadastro e redefinição; o app não consegue apagar a trilha', async () => {
    const admin = await setupAdmin();
    await code(() => auth.login({ usuario: ADMIN.usuario, senha: 'errada' }, IP));
    const rui = await auth.createUser(admin, { nome: 'Rui', usuario: 'rui', cargo: 'corretor' }, IP);
    await auth.resetPassword(admin, rui.id, IP);
    const { rows } = await db.forCompany(admin.empresaId, (q) =>
      q.query<{ acao: string }>('SELECT acao FROM auditoria ORDER BY id'),
    );
    expect(rows.map((r) => r.acao)).toEqual([
      'instalacao.configurada',
      'login.falhou',
      'pessoa.cadastrada',
      'senha.redefinida_pelo_admin',
    ]);
    // a senha temporária nunca vai para a trilha
    const { rows: all } = await db.asOwner.query<{ d: string }>(`SELECT detalhes::text AS d FROM auditoria`);
    expect(all.map((r) => r.d).join()).not.toMatch(/[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}/);
    await expect(db.forCompany(admin.empresaId, (q) => q.query('DELETE FROM auditoria'))).rejects.toThrow();
    await expect(
      db.forCompany(admin.empresaId, (q) => q.query(`UPDATE auditoria SET acao = 'x'`)),
    ).rejects.toThrow();
  });
});
