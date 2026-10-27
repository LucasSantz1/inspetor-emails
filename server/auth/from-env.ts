/**
 * Liga o login da equipe a partir do ambiente: com `DATABASE_URL`, conecta ao PostgreSQL, aplica
 * as migrações pendentes e cria o serviço de login. Sem `DATABASE_URL`, o app segue no modo
 * "código de acesso" (como até a 0.12).
 */
import { randomBytes } from 'node:crypto';
import { createDb, createPgDriver, type Db } from '../db/db.js';
import { migrate } from '../db/migrate.js';
import { parseKeyList, parseMasterKey, type Keyring } from './crypto.js';
import { createAuthService, type AuthService } from './service.js';
import { createAttemptsFromEnv, type AttemptStore } from '../security/attempts.js';
import { createPgTeamBus, type ListenClient, type TeamBus } from '../team/bus.js';

export interface AuthSetup {
  readonly auth: AuthService;
  readonly db: Db;
  /** Contador de tentativas (SEC-09): Redis com REDIS_URL, senão o próprio banco. */
  readonly attempts: AttemptStore;
  readonly migrations: string[];
  readonly ephemeralKey: boolean;
  /** Avisos da equipe entre réplicas (LISTEN/NOTIFY no mesmo banco). */
  readonly bus: TeamBus;
}

/** Problemas de configuração do login que impedem subir em produção. */
export function authConfigProblems(env: NodeJS.ProcessEnv, production: boolean): string[] {
  if (!env.DATABASE_URL?.trim()) return [];
  const problems: string[] = [];
  if (production && !parseMasterKey(env.APP_MASTER_KEY))
    problems.push('APP_MASTER_KEY ausente ou inválida (gere com: openssl rand -base64 32).');
  const previous = (env.APP_MASTER_KEY_ANTERIOR ?? '').split(',').filter((v) => v.trim());
  if (previous.length !== parseKeyList(env.APP_MASTER_KEY_ANTERIOR).length)
    problems.push(
      'APP_MASTER_KEY_ANTERIOR tem chave inválida (cada uma: 32 bytes em base64, separadas por vírgula).',
    );
  return problems;
}

export async function createAuthFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  onAttemptsError: (error: unknown) => void = () => {},
  onBusError: (error: unknown) => void = () => {},
): Promise<AuthSetup | null> {
  const url = env.DATABASE_URL?.trim();
  if (!url) return null;
  let masterKey = parseMasterKey(env.APP_MASTER_KEY);
  const ephemeralKey = !masterKey;
  // Só em desenvolvimento (em produção o servidor nem sobe sem a chave).
  masterKey ??= randomBytes(32);
  const keyring: Keyring = { current: masterKey, previous: parseKeyList(env.APP_MASTER_KEY_ANTERIOR) };
  const db = createDb(await createPgDriver(url));
  const migrations = await migrate(db);
  const attempts = await createAttemptsFromEnv(env, db, onAttemptsError);
  const { default: pg } = await import('pg');
  const bus = createPgTeamBus(
    () =>
      new pg.Client({
        connectionString: url,
        application_name: 'inspetor-emails-avisos',
      }) as unknown as ListenClient,
    (channel, payload) => db.asOwner.query('SELECT pg_notify($1, $2)', [channel, payload]),
    { onError: onBusError },
  );
  return {
    bus,
    auth: createAuthService(db, { masterKey, keyring, attempts }),
    db,
    attempts,
    migrations,
    ephemeralKey,
  };
}
