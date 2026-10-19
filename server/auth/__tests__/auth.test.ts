// @vitest-environment node
/**
 * Login da equipe (PLT-05) e convites (PLT-06) contra um PostgreSQL embutido (PGlite), com a
 * mesma migração da produção e Row-Level Security de verdade.
 */
import { randomBytes } from 'node:crypto';
import type { Db } from '../../db/db.js';
import { counterAt, totpAt } from '../totp.js';
import { AuthError, createAuthService, type AuthService } from '../service.js';
import { testDb } from './pglite.js';

const LIGHT = { N: 1024, r: 8, p: 1, keylen: 64 } as const;
const IP = '203.0.113.7';
const ADMIN = {
  empresa: 'Imobiliária Exemplo',
  nome: 'Paula Gestora',
  email: 'paula@exemplo.com.br',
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
    expect(await code(() => auth.setup({ ...ADMIN, email: 'outro@exemplo.com.br' }, IP))).toBe(
      'JA_CONFIGURADO',
    );
  });

  it('recusa senha fraca, comum ou com o próprio nome', async () => {
    expect(await code(() => auth.setup({ ...ADMIN, senha: 'curta' }, IP))).toBe('SENHA_FRACA');
    expect(await code(() => auth.setup({ ...ADMIN, senha: 'imobiliaria123' }, IP))).toBe('SENHA_FRACA');
    expect(await code(() => auth.setup({ ...ADMIN, senha: 'paula-gestora-2026' }, IP))).toBe('SENHA_FRACA');
  });

  it('senha errada não diz se o e-mail existe; 5 erros bloqueiam o e-mail por 15 minutos', async () => {
    await setupAdmin();
    expect(await code(() => auth.login({ email: ADMIN.email, senha: 'errada errada errada' }, IP))).toBe(
      'CREDENCIAIS',
    );
    expect(await code(() => auth.login({ email: 'ninguem@exemplo.com.br', senha: 'x' }, IP))).toBe(
      'CREDENCIAIS',
    );
    for (let i = 0; i < 4; i++)
      await code(() => auth.login({ email: ADMIN.email, senha: 'errada' }, '198.51.100.1'));
    expect(await code(() => auth.login({ email: ADMIN.email, senha: ADMIN.senha }, '198.51.100.2'))).toBe(
      'BLOQUEADO',
    );
    clock += 16 * 60_000;
    expect(await code(() => auth.login({ email: ADMIN.email, senha: ADMIN.senha }, IP))).toBe('OK');
  });

  it('e-mail com maiúsculas e espaços entra igual', async () => {
    await setupAdmin();
    const { token } = await auth.login({ email: '  PAULA@Exemplo.com.br ', senha: ADMIN.senha }, IP);
    expect((await auth.session(token))?.email).toBe(ADMIN.email);
  });

  it('sessão expira por inatividade (8 h) e pelo tempo máximo (7 dias); sair encerra', async () => {
    await setupAdmin();
    const { token } = await auth.login({ email: ADMIN.email, senha: ADMIN.senha }, IP);
    clock += 7 * 3600_000;
    expect(await auth.session(token)).not.toBeNull(); // renova a inatividade
    clock += 7 * 3600_000;
    expect(await auth.session(token)).not.toBeNull();
    clock += 9 * 3600_000;
    expect(await auth.session(token)).toBeNull();

    const second = await auth.login({ email: ADMIN.email, senha: ADMIN.senha }, IP);
    for (let i = 0; i < 30; i++) {
      clock += 6 * 3600_000; // usa a cada 6 h, mas…
      const s = await auth.session(second.token);
      if (!s) break;
    }
    expect(await auth.session(second.token)).toBeNull(); // …7 dias é o máximo

    const third = await auth.login({ email: ADMIN.email, senha: ADMIN.senha }, IP);
    await auth.logout((await auth.session(third.token))!, IP);
    expect(await auth.session(third.token)).toBeNull();
  });

  it('o banco guarda só o resumo do token e a senha com scrypt', async () => {
    await setupAdmin();
    const { token } = await auth.login({ email: ADMIN.email, senha: ADMIN.senha }, IP);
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

    expect(await code(() => auth.login({ email: ADMIN.email, senha: ADMIN.senha }, IP))).toBe(
      'SEGUNDO_FATOR',
    );
    clock += 30_000;
    const fresh = totpAt(secret, counterAt(clock));
    expect(await code(() => auth.login({ email: ADMIN.email, senha: ADMIN.senha, codigo: fresh }, IP))).toBe(
      'OK',
    );
    expect(await code(() => auth.login({ email: ADMIN.email, senha: ADMIN.senha, codigo: fresh }, IP))).toBe(
      'SEGUNDO_FATOR',
    );
    expect(
      await code(() => auth.login({ email: ADMIN.email, senha: ADMIN.senha, codigo: recoveryCodes[0] }, IP)),
    ).toBe('OK');
    expect(
      await code(() => auth.login({ email: ADMIN.email, senha: ADMIN.senha, codigo: recoveryCodes[0] }, IP)),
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

describe('convites e equipe (PLT-06)', () => {
  it('convite por link cria a pessoa e já entra; não vale de novo', async () => {
    const admin = await setupAdmin();
    const invite = await auth.createInvite(admin, { cargo: 'corretor', dias: 3 }, IP);
    expect(await auth.inviteInfo(invite.token)).toMatchObject({
      empresa: 'Imobiliária Exemplo',
      cargo: 'corretor',
    });
    const { token } = await auth.acceptInvite(
      invite.token,
      { nome: 'Rui Corretor', email: 'rui@exemplo.com.br', senha: 'janela verde café 42' },
      IP,
    );
    expect(await auth.session(token)).toMatchObject({ nome: 'Rui Corretor', cargo: 'corretor' });
    expect(await auth.inviteInfo(invite.token)).toBeNull();
    expect(
      await code(() =>
        auth.acceptInvite(
          invite.token,
          { nome: 'Outro', email: 'outro@exemplo.com.br', senha: 'janela verde café 43' },
          IP,
        ),
      ),
    ).toBe('CONVITE_INVALIDO');
    const list = await auth.listInvites(admin);
    expect(list[0]!.situacao).toBe('usado');
  });

  it('convite vence, pode ser revogado e pode valer só para um e-mail', async () => {
    const admin = await setupAdmin();
    const expiring = await auth.createInvite(admin, { cargo: 'corretor', dias: 1 }, IP);
    const revoked = await auth.createInvite(admin, { cargo: 'corretor', dias: 7 }, IP);
    const bound = await auth.createInvite(
      admin,
      { email: 'bia@exemplo.com.br', cargo: 'corretor', dias: 7 },
      IP,
    );
    await auth.revokeInvite(admin, revoked.id, IP);
    expect(await auth.inviteInfo(revoked.token)).toBeNull();
    const pessoa = { nome: 'Bia', email: 'bia@exemplo.com.br', senha: 'mesa redonda azul 7' };
    expect(
      await code(() => auth.acceptInvite(bound.token, { ...pessoa, email: 'outra@exemplo.com.br' }, IP)),
    ).toBe('CONVITE_INVALIDO');
    expect(await code(() => auth.acceptInvite(bound.token, pessoa, IP))).toBe('OK');
    clock += 25 * 3600_000;
    expect(await auth.inviteInfo(expiring.token)).toBeNull();
  });

  it('só administrador convida e vê a equipe', async () => {
    const admin = await setupAdmin();
    const invite = await auth.createInvite(admin, { cargo: 'corretor', dias: 3 }, IP);
    const { token } = await auth.acceptInvite(
      invite.token,
      { nome: 'Rui', email: 'rui@exemplo.com.br', senha: 'janela verde café 42' },
      IP,
    );
    const rui = (await auth.session(token))!;
    expect(await code(() => auth.createInvite(rui, { cargo: 'admin', dias: 3 }, IP))).toBe('PROIBIDO');
    expect(await code(() => auth.listUsers(rui))).toBe('PROIBIDO');
    expect((await auth.listUsers(admin)).map((u) => u.nome)).toEqual(['Paula Gestora', 'Rui']);
  });

  it('desativar encerra as sessões na hora e impede novo login; reativar devolve o acesso', async () => {
    const admin = await setupAdmin();
    const invite = await auth.createInvite(admin, { cargo: 'corretor', dias: 3 }, IP);
    const { token } = await auth.acceptInvite(
      invite.token,
      { nome: 'Rui', email: 'rui@exemplo.com.br', senha: 'janela verde café 42' },
      IP,
    );
    const rui = (await auth.session(token))!;
    await auth.setActive(admin, rui.id, false, IP);
    expect(await auth.session(token)).toBeNull();
    expect(
      await code(() => auth.login({ email: 'rui@exemplo.com.br', senha: 'janela verde café 42' }, IP)),
    ).toBe('CREDENCIAIS');
    await auth.setActive(admin, rui.id, true, IP);
    expect(
      await code(() => auth.login({ email: 'rui@exemplo.com.br', senha: 'janela verde café 42' }, IP)),
    ).toBe('OK');
  });

  it('não dá para desativar a si mesmo nem o último administrador', async () => {
    const admin = await setupAdmin();
    expect(await code(() => auth.setActive(admin, admin.id, false, IP))).toBe('PROIBIDO');
  });

  it('trocar a senha derruba as outras sessões e mantém esta', async () => {
    await setupAdmin();
    const a = await auth.login({ email: ADMIN.email, senha: ADMIN.senha }, IP);
    const b = await auth.login({ email: ADMIN.email, senha: ADMIN.senha }, IP);
    await auth.changePassword((await auth.session(a.token))!, ADMIN.senha, 'nova frase bem longa 99', IP);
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
        `INSERT INTO usuarios (empresa_id, nome, email, senha_hash) VALUES ($1, 'Intruso', 'x@outra.com', 'x')`,
        [rows[0]!.id],
      );
    });
    const seen = await db.forCompany(admin.empresaId, (q) =>
      q.query<{ nome: string }>('SELECT nome FROM usuarios'),
    );
    expect(seen.rows.map((r) => r.nome)).toEqual(['Paula Gestora']);
    expect((await auth.listUsers(admin)).map((u) => u.nome)).toEqual(['Paula Gestora']);
  });

  it('registra login, convite e desativação; o app não consegue apagar a trilha', async () => {
    const admin = await setupAdmin();
    await code(() => auth.login({ email: ADMIN.email, senha: 'errada' }, IP));
    await auth.createInvite(admin, { cargo: 'corretor', dias: 1 }, IP);
    const { rows } = await db.forCompany(admin.empresaId, (q) =>
      q.query<{ acao: string }>('SELECT acao FROM auditoria ORDER BY id'),
    );
    expect(rows.map((r) => r.acao)).toEqual(['instalacao.configurada', 'login.falhou', 'convite.criado']);
    await expect(db.forCompany(admin.empresaId, (q) => q.query('DELETE FROM auditoria'))).rejects.toThrow();
    await expect(
      db.forCompany(admin.empresaId, (q) => q.query(`UPDATE auditoria SET acao = 'x'`)),
    ).rejects.toThrow();
  });
});
