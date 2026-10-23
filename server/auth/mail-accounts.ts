/**
 * Contas de e-mail guardadas no servidor (PLT-08), uma lista por pessoa.
 *
 * A senha nunca fica em texto: cifra de envelope (chave de dados própria por conta, cifrada pela
 * chave mestra `APP_MASTER_KEY`, que fica fora do banco). O contexto da cifra amarra a senha à
 * conta e à pessoa: copiar a linha para outra conta ou outra pessoa não abre a senha.
 *
 * O navegador nunca recebe a senha de volta. Para usar a conta, ele manda só o id
 * (`contaServidor`) e o servidor monta a conexão com os dados guardados: endereço do servidor,
 * usuário e senha vêm daqui, não do pedido. Assim ninguém consegue apontar a senha guardada para
 * outro servidor.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  mailAccountConnectionSchema,
  serverEndpointSchema,
  type MailAccountConnection,
} from '../../src/shared/mail-api.js';
import { MENSAGEM_SEM_PERMISSAO, pode } from '../../src/shared/permissions.js';
import type { Queryable } from '../db/db.js';
import { openEnvelope, rewrapEnvelope, sealEnvelope, type Envelope, type Keyring } from './crypto.js';
import { AuthError, type AuthService, type SessionUser } from './service.js';

const context = (id: string, usuarioId: string) => `conta-email:${id}:${usuarioId}`;

export const mailAccountInputSchema = z.object({
  id: z.string().uuid().optional(),
  rotulo: z.string().trim().min(1).max(120),
  nomeExibicao: z.string().trim().max(200).default(''),
  email: z.string().trim().min(3).max(320),
  protocol: z.enum(['imap', 'pop3']).default('imap'),
  imap: serverEndpointSchema,
  smtp: serverEndpointSchema,
  allowInvalidCertificate: z.boolean().default(false),
  signature: z
    .object({ text: z.string().max(1000), withLogo: z.boolean() })
    .nullable()
    .optional(),
  /** Obrigatória ao criar; em edição, vazia mantém a guardada. */
  password: z.string().max(1024).optional(),
});
export type MailAccountInput = z.input<typeof mailAccountInputSchema>;

/** O que o navegador vê de uma conta guardada (sem senha). */
export interface StoredMailAccount {
  readonly id: string;
  readonly rotulo: string;
  readonly nomeExibicao: string;
  readonly email: string;
  readonly protocol: 'imap' | 'pop3';
  readonly imap: z.infer<typeof serverEndpointSchema>;
  readonly smtp: z.infer<typeof serverEndpointSchema>;
  readonly allowInvalidCertificate: boolean;
  readonly signature: { text: string; withLogo: boolean } | null;
  readonly atualizadoEm: number;
}

interface Row {
  id: string;
  usuario_id: string;
  rotulo: string;
  nome_exibicao: string;
  email: string;
  protocolo: 'imap' | 'pop3';
  recebimento: z.infer<typeof serverEndpointSchema>;
  envio: z.infer<typeof serverEndpointSchema>;
  aceitar_certificado_invalido: boolean;
  assinatura: { text: string; withLogo: boolean } | null;
  senha_cifrada: Buffer;
  chave_dados_cifrada: Buffer;
  chave_id: string;
  atualizado_em: Date;
}

const COLUMNS = `id, usuario_id, rotulo, nome_exibicao, email::text AS email, protocolo, recebimento, envio,
  aceitar_certificado_invalido, assinatura, senha_cifrada, chave_dados_cifrada, chave_id, atualizado_em`;

const envelopeOf = (r: Row): Envelope => ({
  ciphertext: r.senha_cifrada,
  wrappedKey: r.chave_dados_cifrada,
  keyId: r.chave_id,
});

const toPublic = (r: Row): StoredMailAccount => ({
  id: r.id,
  rotulo: r.rotulo,
  nomeExibicao: r.nome_exibicao,
  email: r.email,
  protocol: r.protocolo,
  imap: r.recebimento,
  smtp: r.envio,
  allowInvalidCertificate: r.aceitar_certificado_invalido,
  signature: r.assinatura,
  atualizadoEm: new Date(r.atualizado_em).getTime(),
});

export type MailAccounts = ReturnType<typeof createMailAccounts>;

export function createMailAccounts(auth: AuthService, now: () => number = Date.now) {
  const { db, ring, audit } = auth.internals;
  const ts = () => new Date(now()).toISOString();

  function requireOwnAccounts(user: SessionUser) {
    if (!pode(user.cargo, 'email.contas'))
      throw new AuthError('PROIBIDO', MENSAGEM_SEM_PERMISSAO['email.contas']);
  }

  async function own(q: Queryable, user: SessionUser, id: string): Promise<Row | undefined> {
    const { rows } = await q.query<Row>(
      `SELECT ${COLUMNS} FROM contas_email WHERE id = $1 AND usuario_id = $2`,
      [id, user.id],
    );
    return rows[0];
  }

  return {
    async list(user: SessionUser): Promise<StoredMailAccount[]> {
      requireOwnAccounts(user);
      return db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<Row>(
          `SELECT ${COLUMNS} FROM contas_email WHERE usuario_id = $1 ORDER BY criado_em`,
          [user.id],
        );
        return rows.map(toPublic);
      });
    },

    async save(user: SessionUser, raw: MailAccountInput, ip: string): Promise<{ id: string }> {
      requireOwnAccounts(user);
      const input = mailAccountInputSchema.parse(raw);
      return db.forCompany(user.empresaId, async (q) => {
        const current = input.id ? await own(q, user, input.id) : undefined;
        if (input.id && !current) throw new AuthError('NAO_ENCONTRADO', 'Conta de e-mail não encontrada.');
        const id = current?.id ?? randomUUID();
        const password = input.password?.length ? input.password : null;
        if (!current && !password) throw new AuthError('INVALIDO', 'Informe a senha da conta.');
        // Mudar para onde a senha vai (servidor, porta, usuário, e-mail) exige digitar a senha de novo:
        // quem pegasse uma sessão não conseguiria mandar a senha guardada para outro servidor.
        if (current && !password) {
          const where = (e: { host: string; port: number; user: string }) =>
            `${e.host.toLowerCase()}|${e.port}|${e.user}`;
          if (
            where(current.recebimento) !== where(input.imap) ||
            where(current.envio) !== where(input.smtp) ||
            current.email.toLowerCase() !== input.email.toLowerCase() ||
            current.protocolo !== input.protocol
          )
            throw new AuthError(
              'INVALIDO',
              'Para mudar o servidor, o usuário ou o e-mail, digite a senha de novo.',
            );
        }
        const env = password ? sealEnvelope(ring, password, context(id, user.id)) : envelopeOf(current!);
        const values = [
          id,
          user.empresaId,
          user.id,
          input.rotulo,
          input.nomeExibicao,
          input.email,
          input.protocol,
          JSON.stringify(input.imap),
          JSON.stringify(input.smtp),
          input.allowInvalidCertificate,
          input.signature ? JSON.stringify(input.signature) : null,
          env.ciphertext,
          env.wrappedKey,
          env.keyId,
          ts(),
        ];
        if (current)
          await q.query(
            `UPDATE contas_email SET rotulo = $4, nome_exibicao = $5, email = $6, protocolo = $7,
                recebimento = $8, envio = $9, aceitar_certificado_invalido = $10, assinatura = $11,
                senha_cifrada = $12, chave_dados_cifrada = $13, chave_id = $14, atualizado_em = $15
              WHERE id = $1 AND empresa_id = $2 AND usuario_id = $3`,
            values,
          );
        else
          await q.query(
            `INSERT INTO contas_email (id, empresa_id, usuario_id, rotulo, nome_exibicao, email, protocolo,
                recebimento, envio, aceitar_certificado_invalido, assinatura, senha_cifrada,
                chave_dados_cifrada, chave_id, criado_em, atualizado_em)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15)`,
            values,
          );
        await audit(q, user.empresaId, user.id, current ? 'conta_email.alterada' : 'conta_email.conectada', {
          alvo: id,
          detalhes: { dominio: input.email.split('@')[1] ?? '', senhaTrocada: !!password && !!current },
          ip,
        });
        return { id };
      });
    },

    async remove(user: SessionUser, id: string, ip: string) {
      requireOwnAccounts(user);
      await db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query(
          'DELETE FROM contas_email WHERE id = $1 AND usuario_id = $2 RETURNING id',
          [id, user.id],
        );
        if (rows.length)
          await audit(q, user.empresaId, user.id, 'conta_email.desconectada', { alvo: id, ip });
      });
    },

    /** Conexão completa (com a senha aberta) para a API de e-mail. Só a dona da conta. */
    async connection(user: SessionUser, id: string): Promise<MailAccountConnection> {
      const row = await db.forCompany(user.empresaId, (q) => own(q, user, id));
      if (!row) throw new AuthError('NAO_ENCONTRADO', 'Conta de e-mail não encontrada. Conecte de novo.');
      return mailAccountConnectionSchema.parse({
        email: row.email,
        protocol: row.protocolo,
        imap: row.recebimento,
        smtp: row.envio,
        password: openEnvelope(ring, envelopeOf(row), context(row.id, row.usuario_id)),
        allowInvalidCertificate: row.aceitar_certificado_invalido,
      });
    },
  };
}

/**
 * Rotação da chave mestra: recifra as chaves de dados das contas de e-mail e os segredos do
 * segundo fator com a chave atual. As senhas em si não mudam. Roda como dono do banco.
 */
export async function rotateKeys(
  q: Queryable,
  ring: Keyring,
  helpers: { rewrapTotp(sealed: Buffer, userId: string): Buffer },
): Promise<{ contas: number; segundoFator: number }> {
  const { rows } = await q.query<Row>(`SELECT ${COLUMNS} FROM contas_email`);
  let contas = 0;
  for (const r of rows) {
    const env = rewrapEnvelope(ring, envelopeOf(r), context(r.id, r.usuario_id));
    if (env.keyId === r.chave_id) continue;
    await q.query('UPDATE contas_email SET chave_dados_cifrada = $2, chave_id = $3 WHERE id = $1', [
      r.id,
      env.wrappedKey,
      env.keyId,
    ]);
    contas++;
  }
  const { rows: users } = await q.query<{
    id: string;
    totp_cifrado: Buffer | null;
    totp_pendente: Buffer | null;
  }>(
    'SELECT id, totp_cifrado, totp_pendente FROM usuarios WHERE totp_cifrado IS NOT NULL OR totp_pendente IS NOT NULL',
  );
  let segundoFator = 0;
  for (const u of users) {
    const cifrado = u.totp_cifrado ? helpers.rewrapTotp(u.totp_cifrado, u.id) : null;
    const pendente = u.totp_pendente ? helpers.rewrapTotp(u.totp_pendente, u.id) : null;
    await q.query('UPDATE usuarios SET totp_cifrado = $2, totp_pendente = $3 WHERE id = $1', [
      u.id,
      cifrado,
      pendente,
    ]);
    segundoFator++;
  }
  return { contas, segundoFator };
}
