/**
 * CRM configurado uma vez para a empresa (INT-05).
 *
 * O administrador conecta o CRM; a equipe toda usa sem ver chave nenhuma. Chaves e tokens ficam em
 * cifra de envelope (como as senhas de e-mail, PLT-08), amarrados à integração e à empresa: copiar
 * a linha para outra empresa não abre os segredos.
 *
 * Para usar, o navegador manda só o id (`integracaoServidor`) e o servidor monta a conexão
 * inteira com o que está guardado. Quem não é administrador não consegue apontar as chaves para
 * outro endereço, nem ver o valor delas.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { CrmConnection } from '../../src/shared/crm-api.js';
import { findProvider, isConnectable } from '../../src/shared/crm-providers.js';
import { MENSAGEM_SEM_PERMISSAO, pode, type Permissao } from '../../src/shared/permissions.js';
import type { Queryable } from '../db/db.js';
import { openEnvelope, rewrapEnvelope, sealEnvelope, type Envelope, type Keyring } from './crypto.js';
import { AuthError, type AuthService, type SessionUser } from './service.js';

const context = (id: string, empresaId: string) => `integracao-crm:${id}:${empresaId}`;
const value = z.string().max(8000);
/** Campos de uma integração: nomes curtos e poucos (o pedido não cresce sem limite). */
const fieldMap = z
  .record(z.string().max(60), value)
  .refine((o) => Object.keys(o).length <= 50, 'Campos demais na integração.');

export const crmIntegrationInputSchema = z.object({
  id: z.string().uuid().optional(),
  provider: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9-]+$/),
  label: z.string().trim().min(1).max(120),
  settings: fieldMap.default({}),
  /** Segredos novos. Vazio ou ausente mantém o guardado. */
  secrets: fieldMap.default({}),
  /** Segredos que o administrador pediu para apagar. */
  clearSecrets: z.array(z.string().max(60)).max(30).default([]),
});
export type CrmIntegrationInput = z.input<typeof crmIntegrationInputSchema>;

/** O que o navegador vê de uma integração da empresa (sem os segredos). */
export interface StoredCrmIntegration {
  readonly id: string;
  readonly provider: string;
  readonly label: string;
  readonly settings: Record<string, string>;
  readonly secretKeys: string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

interface Row {
  id: string;
  empresa_id: string;
  provedor: string;
  rotulo: string;
  configuracao: Record<string, string>;
  chaves: string[];
  segredos_cifrados: Buffer | null;
  chave_dados_cifrada: Buffer | null;
  chave_id: string | null;
  criado_em: Date;
  atualizado_em: Date;
}

const COLUMNS = `id, empresa_id, provedor, rotulo, configuracao, chaves, segredos_cifrados,
  chave_dados_cifrada, chave_id, criado_em, atualizado_em`;

const envelopeOf = (r: Row): Envelope | null =>
  r.segredos_cifrados && r.chave_dados_cifrada && r.chave_id
    ? { ciphertext: r.segredos_cifrados, wrappedKey: r.chave_dados_cifrada, keyId: r.chave_id }
    : null;

const toPublic = (r: Row): StoredCrmIntegration => ({
  id: r.id,
  provider: r.provedor,
  label: r.rotulo,
  settings: { ...r.configuracao },
  secretKeys: [...r.chaves],
  createdAt: new Date(r.criado_em).getTime(),
  updatedAt: new Date(r.atualizado_em).getTime(),
});

export type CrmIntegrations = ReturnType<typeof createCrmIntegrations>;

export function createCrmIntegrations(auth: AuthService, now: () => number = Date.now) {
  const { db, ring, audit } = auth.internals;
  const ts = () => new Date(now()).toISOString();

  function require(user: SessionUser, permissao: Permissao) {
    if (!pode(user.cargo, permissao)) throw new AuthError('PROIBIDO', MENSAGEM_SEM_PERMISSAO[permissao]);
  }

  async function find(q: Queryable, id: string): Promise<Row | undefined> {
    const { rows } = await q.query<Row>(`SELECT ${COLUMNS} FROM integracoes_crm WHERE id = $1`, [id]);
    return rows[0];
  }

  function secretsOf(row: Row): Record<string, string> {
    const env = envelopeOf(row);
    if (!env) return {};
    return JSON.parse(openEnvelope(ring, env, context(row.id, row.empresa_id))) as Record<string, string>;
  }

  /** Só os campos do catálogo passam; o resto é descartado (como no servidor de CRM). */
  function clean(input: z.infer<typeof crmIntegrationInputSchema>, saved: Record<string, string>) {
    const info = findProvider(input.provider);
    if (!info || !isConnectable(info))
      throw new AuthError('INVALIDO', 'Esta integração não está disponível.');
    const settings: Record<string, string> = {};
    const secrets: Record<string, string> = { ...saved };
    let changed = 0;
    for (const field of info.fields) {
      if (field.kind === 'secret') {
        if (input.clearSecrets.includes(field.key) && field.key in secrets) {
          delete secrets[field.key];
          changed++;
        }
        const v = input.secrets[field.key]?.trim();
        if (v) {
          secrets[field.key] = v;
          changed++;
        }
      } else {
        const v = input.settings[field.key]?.trim();
        if (v) settings[field.key] = v;
      }
    }
    for (const k of Object.keys(secrets))
      if (!info.fields.some((f) => f.key === k && f.kind === 'secret')) delete secrets[k];
    return { settings, secrets, changed };
  }

  return {
    async list(user: SessionUser): Promise<StoredCrmIntegration[]> {
      require(user, 'crm.consultar');
      return db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<Row>(`SELECT ${COLUMNS} FROM integracoes_crm ORDER BY criado_em`);
        return rows.map(toPublic);
      });
    },

    async save(user: SessionUser, raw: CrmIntegrationInput, ip: string): Promise<StoredCrmIntegration> {
      require(user, 'crm.integracoes');
      const input = crmIntegrationInputSchema.parse(raw);
      return db.forCompany(user.empresaId, async (q) => {
        const current = input.id ? await find(q, input.id) : undefined;
        if (input.id && !current) throw new AuthError('NAO_ENCONTRADO', 'Integração não encontrada.');
        if (current && current.provedor !== input.provider)
          throw new AuthError('INVALIDO', 'Não dá para trocar o CRM de uma integração. Crie outra.');
        const id = current?.id ?? randomUUID();
        const { settings, secrets, changed } = clean(input, current ? secretsOf(current) : {});
        const keys = Object.keys(secrets).sort();
        const env = keys.length
          ? sealEnvelope(ring, JSON.stringify(secrets), context(id, user.empresaId))
          : null;
        const values = [
          id,
          user.empresaId,
          input.provider,
          input.label,
          JSON.stringify(settings),
          keys,
          env?.ciphertext ?? null,
          env?.wrappedKey ?? null,
          env?.keyId ?? null,
          ts(),
          user.id,
        ];
        const { rows } = current
          ? await q.query<Row>(
              `UPDATE integracoes_crm SET rotulo = $4, configuracao = $5, chaves = $6, segredos_cifrados = $7,
                  chave_dados_cifrada = $8, chave_id = $9, atualizado_em = $10
                WHERE id = $1 AND empresa_id = $2 AND provedor = $3 AND $11::uuid IS NOT NULL
                RETURNING ${COLUMNS}`,
              values,
            )
          : await q.query<Row>(
              `INSERT INTO integracoes_crm (id, empresa_id, provedor, rotulo, configuracao, chaves,
                  segredos_cifrados, chave_dados_cifrada, chave_id, criado_em, atualizado_em, criado_por)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11)
                RETURNING ${COLUMNS}`,
              values,
            );
        await audit(
          q,
          user.empresaId,
          user.id,
          current ? 'crm.integracao_alterada' : 'crm.integracao_criada',
          {
            alvo: id,
            detalhes: { provedor: input.provider, chavesAlteradas: changed },
            ip,
          },
        );
        return toPublic(rows[0]!);
      });
    },

    async remove(user: SessionUser, id: string, ip: string) {
      require(user, 'crm.integracoes');
      await db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{ provedor: string }>(
          'DELETE FROM integracoes_crm WHERE id = $1 RETURNING provedor',
          [id],
        );
        if (rows.length)
          await audit(q, user.empresaId, user.id, 'crm.integracao_removida', {
            alvo: id,
            detalhes: { provedor: rows[0]!.provedor },
            ip,
          });
      });
    },

    /**
     * O conector renovou o token sozinho ("renovar sozinho"): guarda o novo no lugar do antigo.
     * Ação do sistema, feita durante o uso de qualquer pessoa da equipe; fica na trilha.
     */
    async storeRenewedToken(
      user: SessionUser,
      id: string,
      renewed: { apiToken: string; apiTokenExp: string },
      ip: string,
    ): Promise<void> {
      await db.forCompany(user.empresaId, async (q) => {
        const row = await find(q, id);
        if (!row) return;
        const secrets = { ...secretsOf(row), apiToken: renewed.apiToken };
        const settings: Record<string, string> = { ...row.configuracao };
        if (renewed.apiTokenExp) settings.apiTokenExp = renewed.apiTokenExp;
        else delete settings.apiTokenExp;
        const env = sealEnvelope(ring, JSON.stringify(secrets), context(id, user.empresaId));
        await q.query(
          `UPDATE integracoes_crm SET configuracao = $2, chaves = $3, segredos_cifrados = $4,
              chave_dados_cifrada = $5, chave_id = $6, atualizado_em = $7 WHERE id = $1`,
          [
            id,
            JSON.stringify(settings),
            Object.keys(secrets).sort(),
            env.ciphertext,
            env.wrappedKey,
            env.keyId,
            ts(),
          ],
        );
        await audit(q, user.empresaId, user.id, 'crm.token_renovado', {
          alvo: id,
          detalhes: { provedor: row.provedor },
          ip,
        });
      });
    },

    /** Mostra um segredo guardado (ex.: o token da API para copiar). Só administrador; fica na trilha. */
    async reveal(user: SessionUser, id: string, key: string, ip: string): Promise<string | null> {
      require(user, 'crm.integracoes');
      return db.forCompany(user.empresaId, async (q) => {
        const row = await find(q, id);
        if (!row) throw new AuthError('NAO_ENCONTRADO', 'Integração não encontrada.');
        const secret = secretsOf(row)[key] ?? null;
        await audit(q, user.empresaId, user.id, 'crm.chave_exibida', {
          alvo: id,
          detalhes: { provedor: row.provedor, campo: key.slice(0, 60) },
          ip,
        });
        return secret;
      });
    },

    /**
     * Conexão para a API de CRM. Uso normal: só o id, e tudo vem do servidor. Teste do formulário
     * (administrador): os campos digitados, com os segredos em branco completados pelos guardados.
     */
    async connection(user: SessionUser, ref: CrmConnection): Promise<CrmConnection> {
      const id = ref.integracaoServidor!;
      const row = await db.forCompany(user.empresaId, (q) => find(q, id));
      if (!row) throw new AuthError('NAO_ENCONTRADO', 'Integração não encontrada. Peça ao administrador.');
      const saved = secretsOf(row);
      const editing = Object.keys(ref.settings ?? {}).length > 0 || Object.keys(ref.secrets ?? {}).length > 0;
      if (!editing) return { provider: row.provedor, settings: { ...row.configuracao }, secrets: saved };
      // Testar com campos novos usa as chaves guardadas: só quem configura o CRM.
      require(user, 'crm.integracoes');
      const { settings, secrets } = clean(
        crmIntegrationInputSchema.parse({
          provider: row.provedor,
          label: row.rotulo,
          settings: ref.settings,
          secrets: ref.secrets,
          clearSecrets: ref.limparSegredos ?? [],
        }),
        saved,
      );
      return { provider: row.provedor, settings, secrets };
    },
  };
}

/**
 * Rotação da chave mestra: recifra as chaves de dados das integrações (os segredos não mudam).
 * Uma linha que não abre (adulterada ou de uma chave perdida) não trava a rotação das outras: é
 * contada à parte para o administrador conferir.
 */
export async function rotateIntegrationKeys(
  q: Queryable,
  ring: Keyring,
): Promise<{ recifradas: number; ilegiveis: number }> {
  const { rows } = await q.query<Row>(`SELECT ${COLUMNS} FROM integracoes_crm WHERE chave_id IS NOT NULL`);
  let recifradas = 0;
  let ilegiveis = 0;
  for (const r of rows) {
    let env: Envelope;
    try {
      env = rewrapEnvelope(ring, envelopeOf(r)!, context(r.id, r.empresa_id));
    } catch {
      ilegiveis++;
      continue;
    }
    if (env.keyId === r.chave_id) continue;
    await q.query('UPDATE integracoes_crm SET chave_dados_cifrada = $2, chave_id = $3 WHERE id = $1', [
      r.id,
      env.wrappedKey,
      env.keyId,
    ]);
    recifradas++;
  }
  return { recifradas, ilegiveis };
}
