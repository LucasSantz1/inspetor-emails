// @vitest-environment node
/**
 * SEC-09: o bloqueio por tentativas vale para todas as réplicas. Cada armazenamento passa pelos
 * mesmos casos; "duas réplicas" são dois contadores apontando para o mesmo Redis ou banco.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import type { Db } from '../../db/db.js';
import { testDb } from '../../auth/__tests__/pglite.js';
import { createAccessGate } from '../access-gate.js';
import {
  attemptKey,
  connectRedis,
  createMemoryAttempts,
  createPostgresAttempts,
  createRedisAttempts,
  withFallback,
  type AttemptRule,
  type AttemptStore,
  type RedisLike,
} from '../attempts.js';
import type { AuthError } from '../../auth/service.js';
import { createAuthService } from '../../auth/service.js';

const RULE: AttemptRule = { max: 3, windowMs: 60_000, blockMs: 120_000 };

/** Casos comuns. `replica()` devolve um contador novo sobre o mesmo armazenamento. */
function commonCases(name: string, replica: () => AttemptStore, advance: (ms: number) => Promise<void>) {
  describe(name, () => {
    it('bloqueia na 3ª falha, mesmo com cada falha numa réplica diferente', async () => {
      const [a, b, c] = [replica(), replica(), replica()];
      expect(await a.fail('ip:1', RULE)).toBe(0);
      expect(await b.fail('ip:1', RULE)).toBe(0);
      expect(await c.fail('ip:1', RULE)).toBe(120);
      expect(await a.blocked('ip:1')).toBeGreaterThan(100);
      expect(await b.blocked('ip:2')).toBe(0);
    });

    it('acertar zera as falhas; o bloqueio vence sozinho', async () => {
      const s = replica();
      await s.fail('u', RULE);
      await s.fail('u', RULE);
      await replica().clear('u');
      expect(await s.fail('u', RULE)).toBe(0);
      await s.fail('u', RULE);
      expect(await s.fail('u', RULE)).toBe(120);
      await advance(121_000);
      expect(await replica().blocked('u')).toBe(0);
    });

    it('falhas antigas saem da janela', async () => {
      const s = replica();
      await s.fail('v', RULE);
      await s.fail('v', RULE);
      await advance(61_000);
      expect(await s.fail('v', RULE)).toBe(0);
      expect(await s.blocked('v')).toBe(0);
    });
  });
}

// ─── Memória ──────────────────────────────────────────────────────────────────

let clock = 0;
const memory = createMemoryAttempts(() => clock);
commonCases(
  'memória (uma réplica)',
  () => memory,
  async (ms) => {
    clock += ms;
  },
);

describe('memória: limites', () => {
  it('pedidos por minuto e memória limitada sem soltar bloqueados', async () => {
    let t = 0;
    const s = createMemoryAttempts(() => t, 5);
    expect(await s.hit('a', 2, 60_000)).toBe(0);
    expect(await s.hit('a', 2, 60_000)).toBe(0);
    expect(await s.hit('a', 2, 60_000)).toBe(60);
    t = 60_000;
    expect(await s.hit('a', 2, 60_000)).toBe(0);
    expect(await s.hit('a', 0, 60_000)).toBe(0);
    await s.fail('alvo', { max: 1, windowMs: 1000, blockMs: 60_000 });
    for (let i = 0; i < 100; i++) await s.fail(`x${i}`, RULE);
    expect(await s.blocked('alvo')).toBe(60);
  });

  it('a chave sai do processo só como resumo', () => {
    expect(attemptKey('login-ip:203.0.113.9')).not.toContain('203');
    expect(attemptKey('a')).toHaveLength(32);
  });
});

// ─── PostgreSQL ───────────────────────────────────────────────────────────────

describe('PostgreSQL', () => {
  let db: Db;
  let t = 1_700_000_000_000;
  beforeAll(async () => {
    ({ db } = await testDb());
  });
  afterAll(() => db.close());

  commonCases(
    'PostgreSQL (réplicas sobre o mesmo banco)',
    () => createPostgresAttempts(db, () => t),
    async (ms) => {
      t += ms;
    },
  );

  it('guarda só o resumo da chave e o papel do app não lê a tabela', async () => {
    await createPostgresAttempts(db, () => t).fail('login-usuario:paula', RULE);
    const { rows } = await db.asOwner.query<{ chave: string }>('SELECT chave FROM tentativas');
    expect(rows.map((r) => r.chave)).toContain(attemptKey('login-usuario:paula'));
    expect(rows.some((r) => r.chave.includes('paula'))).toBe(false);
    await expect(
      db.ownerTx(async (q) => {
        await q.query('SET LOCAL ROLE inspetor_app');
        await q.query('SELECT * FROM tentativas');
      }),
    ).rejects.toThrow(/permission denied/);
  });

  it('login: errar a senha em réplicas diferentes bloqueia o usuário (5 erros)', async () => {
    const LIGHT = { N: 1024, r: 8, p: 1, keylen: 64 } as const;
    const key = randomBytes(32);
    const replicas = [0, 1].map(() =>
      createAuthService(db, {
        masterKey: key,
        passwordParams: LIGHT,
        attempts: createPostgresAttempts(db, () => t),
        now: () => t,
      }),
    );
    await replicas[0]!.setup(
      { empresa: 'Exemplo', nome: 'Rui Admin', usuario: 'rui', senha: 'cavalo azul bateria grampo' },
      '198.51.100.1',
    );
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) {
      try {
        await replicas[i % 2]!.login(
          { usuario: 'rui', senha: `errada ${i} xxxxxxxx` },
          `198.51.100.${10 + i}`,
        );
      } catch (e) {
        codes.push((e as AuthError).code);
      }
    }
    expect(codes).toEqual([
      'CREDENCIAIS',
      'CREDENCIAIS',
      'CREDENCIAIS',
      'CREDENCIAIS',
      'CREDENCIAIS',
      'BLOQUEADO',
    ]);
    // Nem a senha certa entra na outra réplica enquanto durar o bloqueio.
    await expect(
      replicas[1]!.login({ usuario: 'rui', senha: 'cavalo azul bateria grampo' }, '198.51.100.99'),
    ).rejects.toMatchObject({ code: 'BLOQUEADO' });
  });
});

// ─── Redis (servidor de verdade, se instalado) ────────────────────────────────

const hasRedis = spawnSync('redis-server', ['--version']).status === 0;

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
}

describe.skipIf(!hasRedis)('Redis', () => {
  let proc: ChildProcess;
  let redis: RedisLike;
  let port: number;
  beforeAll(async () => {
    port = await freePort();
    proc = spawn('redis-server', ['--port', String(port), '--save', '', '--appendonly', 'no'], {
      stdio: 'ignore',
    });
    for (let i = 0; i < 50; i++) {
      try {
        redis = await connectRedis(`redis://127.0.0.1:${port}`);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  });
  afterAll(async () => {
    await redis?.close?.();
    proc?.kill();
  });

  // O Redis conta o tempo sozinho: a janela usa milissegundos curtos.
  const FAST: AttemptRule = { max: 3, windowMs: 300, blockMs: 400 };
  it('bloqueia entre réplicas e libera quando o tempo vence', async () => {
    const [a, b] = [createRedisAttempts(redis), createRedisAttempts(redis)];
    await a.fail('ip:9', FAST);
    await b.fail('ip:9', FAST);
    expect(await a.fail('ip:9', FAST)).toBe(1);
    expect(await b.blocked('ip:9')).toBe(1);
    await new Promise((r) => setTimeout(r, 450));
    expect(await b.blocked('ip:9')).toBe(0);
  });

  it('pedidos por minuto contam para todas as réplicas', async () => {
    const [a, b] = [createRedisAttempts(redis), createRedisAttempts(redis)];
    expect(await a.hit('pedidos:1', 2, 60_000)).toBe(0);
    expect(await b.hit('pedidos:1', 2, 60_000)).toBe(0);
    expect(await a.hit('pedidos:1', 2, 60_000)).toBeGreaterThan(55);
  });

  it('código de acesso: 10 erros espalhados em duas réplicas bloqueiam o IP', async () => {
    const CODE = 'codigo-de-teste-123';
    const gates = [0, 1].map(() =>
      createAccessGate({ accessCode: CODE, required: true, store: createRedisAttempts(redis, 'g:') }),
    );
    for (let i = 0; i < 10; i++) await gates[i % 2]!.check('192.0.2.7', 'errado');
    expect(await gates[0]!.check('192.0.2.7', CODE)).toMatchObject({ status: 429 });
  });

  it('Redis fora do ar: conta na memória da réplica e avisa uma vez', async () => {
    const dead = await connectRedis(`redis://127.0.0.1:${port}`);
    await dead.close?.();
    const errors: unknown[] = [];
    const s = withFallback(createRedisAttempts(dead), (e) => errors.push(e));
    for (let i = 0; i < 3; i++) await s.fail('ip:x', RULE);
    expect(await s.blocked('ip:x')).toBeGreaterThan(0);
    expect(errors).toHaveLength(1);
  });
});
