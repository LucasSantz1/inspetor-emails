/**
 * Caixa da equipe (PRD-02) e notas internas (PRD-03).
 *
 * - O administrador (ou o gestor) conecta uma conta da empresa, como contato@, e escolhe quem
 *   participa. A senha fica em cifra de envelope amarrada à caixa e à empresa; quem participa usa
 *   a caixa mandando só o id (`caixaServidor`), como nas contas pessoais.
 * - Cada conversa tem status (novo, em andamento, resolvido) e responsável. Quem abre a resposta
 *   avisa que está respondendo; quem chega depois vê "Fulano está respondendo" ou "Fulano já
 *   respondeu", e o app pergunta antes de mandar uma segunda resposta.
 * - Notas internas ficam no banco do app e nunca vão para o cliente. `@usuario` menciona um colega
 *   que participa da caixa; ele recebe o aviso na hora.
 * - O servidor não guarda assunto, remetente nem texto dos e-mails: a conversa é um resumo SHA-256
 *   do Message-ID da primeira mensagem (veja `src/shared/conversation-key.ts`).
 */
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CONVERSATION_KEY, conversationRoot, type ThreadHeaders } from '../../src/shared/conversation-key.js';
import {
  mailAccountConnectionSchema,
  serverEndpointSchema,
  type MailAccountConnection,
} from '../../src/shared/mail-api.js';
import { MENSAGEM_SEM_PERMISSAO, pode, type Permissao } from '../../src/shared/permissions.js';
import type { Queryable } from '../db/db.js';
import { openEnvelope, rewrapEnvelope, sealEnvelope, type Envelope, type Keyring } from '../auth/crypto.js';
import { AuthError, type AuthService, type SessionUser } from '../auth/service.js';
import type { TeamBus } from './bus.js';
import type {
  ConversationState,
  ConversationStatus,
  Note,
  PendingMention,
  Person,
  StoredSharedInbox,
} from '../../src/shared/team-api.js';

export type { ConversationState, ConversationStatus, Note, PendingMention, Person, StoredSharedInbox };

const context = (id: string, empresaId: string) => `caixa-compartilhada:${id}:${empresaId}`;

/** Quanto tempo "Fulano está respondendo" vale sem renovar (a tela renova enquanto escreve). */
export const REPLYING_TTL_MS = 3 * 60_000;
const MAX_MEMBERS = 200;

export const sharedInboxInputSchema = z.object({
  id: z.string().uuid().optional(),
  rotulo: z.string().trim().min(1).max(120),
  nomeExibicao: z.string().trim().max(200).default(''),
  email: z.string().trim().min(3).max(320),
  imap: serverEndpointSchema,
  smtp: serverEndpointSchema,
  allowInvalidCertificate: z.boolean().default(false),
  signature: z
    .object({ text: z.string().max(1000), withLogo: z.boolean() })
    .nullable()
    .optional(),
  /** Obrigatória ao criar; em edição, vazia mantém a guardada. */
  password: z.string().max(1024).optional(),
  membros: z.array(z.string().uuid()).max(MAX_MEMBERS).default([]),
});
export type SharedInboxInput = z.input<typeof sharedInboxInputSchema>;

export const conversationKeySchema = z.string().regex(CONVERSATION_KEY);
export const conversationStatusSchema = z.enum(['novo', 'andamento', 'resolvido']);

interface InboxRow {
  id: string;
  empresa_id: string;
  rotulo: string;
  nome_exibicao: string;
  email: string;
  recebimento: z.infer<typeof serverEndpointSchema>;
  envio: z.infer<typeof serverEndpointSchema>;
  aceitar_certificado_invalido: boolean;
  assinatura: { text: string; withLogo: boolean } | null;
  senha_cifrada: Buffer;
  chave_dados_cifrada: Buffer;
  chave_id: string;
  atualizado_em: Date;
}

const INBOX_COLUMNS = `id, empresa_id, rotulo, nome_exibicao, email::text AS email, recebimento, envio,
  aceitar_certificado_invalido, assinatura, senha_cifrada, chave_dados_cifrada, chave_id, atualizado_em`;

const envelopeOf = (r: InboxRow): Envelope => ({
  ciphertext: r.senha_cifrada,
  wrappedKey: r.chave_dados_cifrada,
  keyId: r.chave_id,
});

const ms = (d: Date | string | null) => (d ? new Date(d).getTime() : null);

/** Resumo SHA-256 da conversa (o mesmo que o navegador calcula). */
export function conversationKeyOf(root: string): string {
  return createHash('sha256').update(root, 'utf8').digest('hex');
}

/** Chave da conversa de uma resposta enviada (References/In-Reply-To), ou null. */
export function replyConversationKey(headers: ThreadHeaders): string | null {
  if (!headers.inReplyTo && !(headers.references && headers.references.length)) return null;
  const root = conversationRoot({ ...headers, messageId: null });
  return root ? conversationKeyOf(root) : null;
}

/** `@usuario` no texto da nota (o mesmo formato do nome de usuário do login). */
export function mentionedUsernames(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(^|[^\w@.])@([a-z0-9][a-z0-9._-]{0,62}[a-z0-9]|[a-z0-9])/gi))
    out.add(m[2]!.toLowerCase());
  return [...out];
}

export type SharedInboxes = ReturnType<typeof createSharedInboxes>;

export function createSharedInboxes(auth: AuthService, bus: TeamBus, now: () => number = Date.now) {
  const { db, ring, audit } = auth.internals;
  const ts = (t = now()) => new Date(t).toISOString();

  function require(user: SessionUser, permissao: Permissao) {
    if (!pode(user.cargo, permissao)) throw new AuthError('PROIBIDO', MENSAGEM_SEM_PERMISSAO[permissao]);
  }

  async function inbox(q: Queryable, id: string): Promise<InboxRow | undefined> {
    const { rows } = await q.query<InboxRow>(
      `SELECT ${INBOX_COLUMNS} FROM caixas_compartilhadas WHERE id = $1`,
      [id],
    );
    return rows[0];
  }

  async function isMember(q: Queryable, caixaId: string, userId: string) {
    const { rows } = await q.query('SELECT 1 FROM caixas_membros WHERE caixa_id = $1 AND usuario_id = $2', [
      caixaId,
      userId,
    ]);
    return rows.length > 0;
  }

  /** Só quem participa abre a caixa, as conversas e as notas (nem o administrador "espia"). */
  async function requireMember(q: Queryable, user: SessionUser, caixaId: string) {
    if (!(await isMember(q, caixaId, user.id)))
      throw new AuthError('NAO_ENCONTRADO', 'Caixa da equipe não encontrada ou você não participa dela.');
  }

  async function members(q: Queryable, caixaIds: readonly string[]): Promise<Map<string, Person[]>> {
    const map = new Map<string, Person[]>();
    if (!caixaIds.length) return map;
    const { rows } = await q.query<{ caixa_id: string; id: string; nome: string; usuario: string }>(
      `SELECT m.caixa_id, u.id, u.nome, u.usuario::text AS usuario
         FROM caixas_membros m JOIN usuarios u ON u.id = m.usuario_id
        WHERE m.caixa_id = ANY($1::uuid[]) AND u.ativo
        ORDER BY u.nome`,
      [caixaIds],
    );
    for (const r of rows) {
      const list = map.get(r.caixa_id) ?? [];
      list.push({ id: r.id, nome: r.nome, usuario: r.usuario });
      map.set(r.caixa_id, list);
    }
    return map;
  }

  async function conversationId(q: Queryable, caixaId: string, chave: string, user: SessionUser) {
    const { rows } = await q.query<{ id: string }>(
      `INSERT INTO conversas (empresa_id, caixa_id, chave, criado_em, atualizado_em)
            VALUES ($1, $2, $3, $4, $4)
       ON CONFLICT (caixa_id, chave) DO UPDATE SET chave = EXCLUDED.chave
       RETURNING id`,
      [user.empresaId, caixaId, chave, ts()],
    );
    return rows[0]!.id;
  }

  async function states(
    q: Queryable,
    user: SessionUser,
    caixaId: string,
    chave?: string,
  ): Promise<ConversationState[]> {
    const { rows } = await q.query<{
      chave: string;
      status: ConversationStatus;
      status_em: Date | null;
      sp_id: string | null;
      sp_nome: string | null;
      sp_usuario: string | null;
      r_id: string | null;
      r_nome: string | null;
      r_usuario: string | null;
      ultima_resposta_em: Date | null;
      ur_id: string | null;
      ur_nome: string | null;
      ur_usuario: string | null;
      rp_id: string | null;
      rp_nome: string | null;
      rp_usuario: string | null;
      respondendo_ate: Date | null;
      notas: string;
      mencoes: string;
      atualizado_em: Date;
    }>(
      `SELECT c.chave, c.status, c.status_em,
              sp.id AS sp_id, sp.nome AS sp_nome, sp.usuario::text AS sp_usuario,
              r.id AS r_id, r.nome AS r_nome, r.usuario::text AS r_usuario,
              c.ultima_resposta_em,
              ur.id AS ur_id, ur.nome AS ur_nome, ur.usuario::text AS ur_usuario,
              rp.id AS rp_id, rp.nome AS rp_nome, rp.usuario::text AS rp_usuario, c.respondendo_ate,
              (SELECT count(*) FROM notas n WHERE n.conversa_id = c.id) AS notas,
              (SELECT count(*) FROM notas n JOIN notas_mencoes nm ON nm.nota_id = n.id
                WHERE n.conversa_id = c.id AND nm.usuario_id = $2 AND nm.lida_em IS NULL) AS mencoes,
              c.atualizado_em
         FROM conversas c
         LEFT JOIN usuarios sp ON sp.id = c.status_por
         LEFT JOIN usuarios r ON r.id = c.responsavel_id
         LEFT JOIN usuarios ur ON ur.id = c.ultima_resposta_por
         LEFT JOIN usuarios rp ON rp.id = c.respondendo_por
        WHERE c.caixa_id = $1 AND ($3::text IS NULL OR c.chave = $3)
        ORDER BY c.atualizado_em DESC
        LIMIT 5000`,
      [caixaId, user.id, chave ?? null],
    );
    const person = (id: string | null, nome: string | null, usuario: string | null): Person | null =>
      id ? { id, nome: nome ?? '', usuario: usuario ?? '' } : null;
    const t = now();
    return rows.map((r) => ({
      chave: r.chave,
      status: r.status,
      statusEm: ms(r.status_em),
      statusPor: person(r.sp_id, r.sp_nome, r.sp_usuario),
      responsavel: person(r.r_id, r.r_nome, r.r_usuario),
      ultimaResposta: r.ultima_resposta_em
        ? { por: person(r.ur_id, r.ur_nome, r.ur_usuario), em: ms(r.ultima_resposta_em)! }
        : null,
      respondendo:
        r.rp_id && r.rp_id !== user.id && r.respondendo_ate && new Date(r.respondendo_ate).getTime() > t
          ? person(r.rp_id, r.rp_nome, r.rp_usuario)
          : null,
      notas: Number(r.notas),
      mencoesNaoLidas: Number(r.mencoes),
      atualizadoEm: ms(r.atualizado_em)!,
    }));
  }

  const blank = (chave: string): ConversationState => ({
    chave,
    status: 'novo',
    statusEm: null,
    statusPor: null,
    responsavel: null,
    ultimaResposta: null,
    respondendo: null,
    notas: 0,
    mencoesNaoLidas: 0,
    atualizadoEm: 0,
  });

  async function stateOf(q: Queryable, user: SessionUser, caixaId: string, chave: string) {
    return (await states(q, user, caixaId, chave))[0] ?? blank(chave);
  }

  const changed = (user: SessionUser, caixa: string, chave: string) =>
    bus.publish({ tipo: 'conversa', empresa: user.empresaId, caixa, chave }).catch(() => undefined);

  return {
    /** Caixas em que a pessoa participa; administrador e gestor veem todas (para configurar). */
    async list(user: SessionUser): Promise<StoredSharedInbox[]> {
      require(user, 'email.ler');
      return db.forCompany(user.empresaId, async (q) => {
        const all = pode(user.cargo, 'caixas.gerir');
        const { rows } = await q.query<InboxRow>(
          all
            ? `SELECT ${INBOX_COLUMNS} FROM caixas_compartilhadas ORDER BY criado_em`
            : `SELECT ${INBOX_COLUMNS} FROM caixas_compartilhadas c
                WHERE EXISTS (SELECT 1 FROM caixas_membros m WHERE m.caixa_id = c.id AND m.usuario_id = $1)
                ORDER BY criado_em`,
          all ? [] : [user.id],
        );
        const people = await members(
          q,
          rows.map((r) => r.id),
        );
        return rows.map((r) => {
          const membros = people.get(r.id) ?? [];
          return {
            id: r.id,
            rotulo: r.rotulo,
            nomeExibicao: r.nome_exibicao,
            email: r.email,
            imap: r.recebimento,
            smtp: r.envio,
            allowInvalidCertificate: r.aceitar_certificado_invalido,
            signature: r.assinatura,
            membros,
            participo: membros.some((m) => m.id === user.id),
            atualizadoEm: new Date(r.atualizado_em).getTime(),
          };
        });
      });
    },

    async save(user: SessionUser, raw: SharedInboxInput, ip: string): Promise<{ id: string }> {
      require(user, 'caixas.gerir');
      const input = sharedInboxInputSchema.parse(raw);
      const result = await db.forCompany(user.empresaId, async (q) => {
        const current = input.id ? await inbox(q, input.id) : undefined;
        if (input.id && !current) throw new AuthError('NAO_ENCONTRADO', 'Caixa da equipe não encontrada.');
        const id = current?.id ?? randomUUID();
        const password = input.password?.length ? input.password : null;
        if (!current && !password) throw new AuthError('INVALIDO', 'Informe a senha da caixa.');
        if (current && !password) {
          const where = (e: { host: string; port: number; user: string }) =>
            `${e.host.toLowerCase()}|${e.port}|${e.user}`;
          if (
            where(current.recebimento) !== where(input.imap) ||
            where(current.envio) !== where(input.smtp) ||
            current.email.toLowerCase() !== input.email.toLowerCase()
          )
            throw new AuthError(
              'INVALIDO',
              'Para mudar o servidor, o usuário ou o e-mail, digite a senha de novo.',
            );
        }
        // Só gente ativa da própria empresa (a RLS já filtra a empresa).
        const wanted = [...new Set(input.membros)];
        const { rows: valid } = await q.query<{ id: string }>(
          'SELECT id FROM usuarios WHERE id = ANY($1::uuid[]) AND ativo',
          [wanted],
        );
        if (valid.length !== wanted.length)
          throw new AuthError('INVALIDO', 'Alguém da lista não está na equipe ou foi desativado.');

        const env = password
          ? sealEnvelope(ring, password, context(id, user.empresaId))
          : envelopeOf(current!);
        const values = [
          id,
          user.empresaId,
          input.rotulo,
          input.nomeExibicao,
          input.email,
          JSON.stringify(input.imap),
          JSON.stringify(input.smtp),
          input.allowInvalidCertificate,
          input.signature ? JSON.stringify(input.signature) : null,
          env.ciphertext,
          env.wrappedKey,
          env.keyId,
          ts(),
          user.id,
        ];
        if (current)
          await q.query(
            `UPDATE caixas_compartilhadas SET rotulo = $3, nome_exibicao = $4, email = $5, recebimento = $6,
                envio = $7, aceitar_certificado_invalido = $8, assinatura = $9, senha_cifrada = $10,
                chave_dados_cifrada = $11, chave_id = $12, atualizado_em = $13
              WHERE id = $1 AND empresa_id = $2`,
            values.slice(0, 13),
          );
        else
          await q.query(
            `INSERT INTO caixas_compartilhadas (id, empresa_id, rotulo, nome_exibicao, email, recebimento, envio,
                aceitar_certificado_invalido, assinatura, senha_cifrada, chave_dados_cifrada, chave_id,
                criado_em, atualizado_em, criado_por)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13, $14)`,
            values,
          );
        const { rows: before } = await q.query<{ usuario_id: string }>(
          'SELECT usuario_id FROM caixas_membros WHERE caixa_id = $1',
          [id],
        );
        const had = new Set(before.map((r) => r.usuario_id));
        const entraram = wanted.filter((m) => !had.has(m));
        const sairam = [...had].filter((m) => !wanted.includes(m));
        if (sairam.length)
          await q.query('DELETE FROM caixas_membros WHERE caixa_id = $1 AND usuario_id = ANY($2::uuid[])', [
            id,
            sairam,
          ]);
        for (const m of entraram)
          await q.query('INSERT INTO caixas_membros (caixa_id, usuario_id, empresa_id) VALUES ($1, $2, $3)', [
            id,
            m,
            user.empresaId,
          ]);
        await audit(q, user.empresaId, user.id, current ? 'caixa.alterada' : 'caixa.criada', {
          alvo: id,
          detalhes: {
            dominio: input.email.split('@')[1] ?? '',
            senhaTrocada: !!password && !!current,
            entraram: entraram.length,
            sairam: sairam.length,
          },
          ip,
        });
        return { id };
      });
      await bus.publish({ tipo: 'caixas', empresa: user.empresaId }).catch(() => undefined);
      return result;
    },

    async remove(user: SessionUser, id: string, ip: string) {
      require(user, 'caixas.gerir');
      await db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query('DELETE FROM caixas_compartilhadas WHERE id = $1 RETURNING id', [id]);
        if (rows.length) await audit(q, user.empresaId, user.id, 'caixa.removida', { alvo: id, ip });
      });
      await bus.publish({ tipo: 'caixas', empresa: user.empresaId }).catch(() => undefined);
    },

    /** Conexão completa (com a senha aberta) para a API de e-mail. Só quem participa. */
    async connection(user: SessionUser, id: string): Promise<MailAccountConnection> {
      const row = await db.forCompany(user.empresaId, async (q) => {
        await requireMember(q, user, id);
        return inbox(q, id);
      });
      if (!row) throw new AuthError('NAO_ENCONTRADO', 'Caixa da equipe não encontrada.');
      return mailAccountConnectionSchema.parse({
        email: row.email,
        protocol: 'imap',
        imap: row.recebimento,
        smtp: row.envio,
        password: openEnvelope(ring, envelopeOf(row), context(row.id, row.empresa_id)),
        allowInvalidCertificate: row.aceitar_certificado_invalido,
      });
    },

    /** Ids das caixas em que a pessoa participa (para filtrar os avisos em tempo real). */
    async memberOf(user: SessionUser): Promise<string[]> {
      return db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{ caixa_id: string }>(
          'SELECT caixa_id FROM caixas_membros WHERE usuario_id = $1',
          [user.id],
        );
        return rows.map((r) => r.caixa_id);
      });
    },

    /** Estado das conversas da caixa que alguém já mexeu (as outras estão "novo", sem responsável). */
    async conversations(user: SessionUser, caixaId: string): Promise<ConversationState[]> {
      require(user, 'email.ler');
      return db.forCompany(user.empresaId, async (q) => {
        await requireMember(q, user, caixaId);
        return states(q, user, caixaId);
      });
    },

    async update(
      user: SessionUser,
      caixaId: string,
      chave: string,
      patch: { status?: ConversationStatus; responsavelId?: string | null },
      ip: string,
    ): Promise<ConversationState> {
      require(user, 'conversas.atender');
      const state = await db.forCompany(user.empresaId, async (q) => {
        await requireMember(q, user, caixaId);
        if (patch.responsavelId && !(await isMember(q, caixaId, patch.responsavelId)))
          throw new AuthError('INVALIDO', 'O responsável precisa participar da caixa.');
        const id = await conversationId(q, caixaId, chave, user);
        const sets: string[] = ['atualizado_em = $2'];
        const values: unknown[] = [id, ts()];
        if (patch.status) {
          values.push(patch.status, user.id);
          sets.push(`status = $${values.length - 1}`, `status_por = $${values.length}`, 'status_em = $2');
        }
        if (patch.responsavelId !== undefined) {
          values.push(patch.responsavelId);
          sets.push(`responsavel_id = $${values.length}`);
        }
        await q.query(`UPDATE conversas SET ${sets.join(', ')} WHERE id = $1`, values);
        if (patch.status)
          await audit(q, user.empresaId, user.id, 'conversa.status', {
            alvo: id,
            detalhes: { status: patch.status },
            ip,
          });
        if (patch.responsavelId !== undefined)
          await audit(q, user.empresaId, user.id, 'conversa.responsavel', {
            alvo: id,
            detalhes: { responsavel: patch.responsavelId, proprio: patch.responsavelId === user.id },
            ip,
          });
        return stateOf(q, user, caixaId, chave);
      });
      await changed(user, caixaId, chave);
      return state;
    },

    /**
     * Abriu (ou continua escrevendo) a resposta: vale por alguns minutos. Devolve o estado, para a
     * tela avisar se outra pessoa está respondendo ou já respondeu.
     */
    async replying(user: SessionUser, caixaId: string, chave: string, on: boolean) {
      require(user, 'email.enviar');
      const state = await db.forCompany(user.empresaId, async (q) => {
        await requireMember(q, user, caixaId);
        if (on) {
          const id = await conversationId(q, caixaId, chave, user);
          // Não toma o lugar de quem já está respondendo: o primeiro fica como "respondendo".
          await q.query(
            `UPDATE conversas SET respondendo_por = $2, respondendo_ate = $3
              WHERE id = $1 AND (respondendo_por IS NULL OR respondendo_por = $2 OR respondendo_ate < $4)`,
            [id, user.id, ts(now() + REPLYING_TTL_MS), ts()],
          );
        } else
          await q.query(
            `UPDATE conversas SET respondendo_por = NULL, respondendo_ate = NULL
              WHERE caixa_id = $1 AND chave = $2 AND respondendo_por = $3`,
            [caixaId, chave, user.id],
          );
        return stateOf(q, user, caixaId, chave);
      });
      await changed(user, caixaId, chave);
      return state;
    },

    /** A resposta saiu pela caixa: registra quem respondeu (chamado pelo servidor, depois do envio). */
    async recordReply(user: SessionUser, caixaId: string, chave: string) {
      await db.forCompany(user.empresaId, async (q) => {
        const id = await conversationId(q, caixaId, chave, user);
        const t = ts();
        await q.query(
          `UPDATE conversas SET ultima_resposta_em = $2, ultima_resposta_por = $3, atualizado_em = $2,
              respondendo_por = CASE WHEN respondendo_por = $3 THEN NULL ELSE respondendo_por END,
              respondendo_ate = CASE WHEN respondendo_por = $3 THEN NULL ELSE respondendo_ate END,
              responsavel_id = COALESCE(responsavel_id, $3),
              status = CASE WHEN status = 'novo' THEN 'andamento' ELSE status END,
              status_em = CASE WHEN status = 'novo' THEN $2 ELSE status_em END,
              status_por = CASE WHEN status = 'novo' THEN $3 ELSE status_por END
            WHERE id = $1`,
          [id, t, user.id],
        );
      });
      await changed(user, caixaId, chave);
    },

    /** Notas da conversa; as menções a quem lê ficam marcadas como lidas. */
    async notes(user: SessionUser, caixaId: string, chave: string): Promise<Note[]> {
      require(user, 'email.ler');
      return db.forCompany(user.empresaId, async (q) => {
        await requireMember(q, user, caixaId);
        const { rows } = await q.query<{
          id: string;
          texto: string;
          criado_em: Date;
          a_id: string | null;
          a_nome: string | null;
          a_usuario: string | null;
          mencoes: Person[] | null;
        }>(
          `SELECT n.id, n.texto, n.criado_em, a.id AS a_id, a.nome AS a_nome, a.usuario::text AS a_usuario,
                  (SELECT json_agg(json_build_object('id', u.id, 'nome', u.nome, 'usuario', u.usuario::text)
                                   ORDER BY u.nome)
                     FROM notas_mencoes nm JOIN usuarios u ON u.id = nm.usuario_id
                    WHERE nm.nota_id = n.id) AS mencoes
             FROM notas n
             JOIN conversas c ON c.id = n.conversa_id
             LEFT JOIN usuarios a ON a.id = n.autor_id
            WHERE c.caixa_id = $1 AND c.chave = $2
            ORDER BY n.criado_em
            LIMIT 500`,
          [caixaId, chave],
        );
        const { rows: read } = await q.query(
          `UPDATE notas_mencoes nm SET lida_em = $3
             FROM notas n JOIN conversas c ON c.id = n.conversa_id
            WHERE nm.nota_id = n.id AND c.caixa_id = $1 AND c.chave = $2
              AND nm.usuario_id = $4 AND nm.lida_em IS NULL
           RETURNING nm.nota_id`,
          [caixaId, chave, ts(), user.id],
        );
        if (read.length) void changed(user, caixaId, chave);
        return rows.map((r) => ({
          id: r.id,
          autor: r.a_id ? { id: r.a_id, nome: r.a_nome ?? '', usuario: r.a_usuario ?? '' } : null,
          texto: r.texto,
          mencoes: r.mencoes ?? [],
          criadoEm: ms(r.criado_em)!,
          minha: r.a_id === user.id,
        }));
      });
    },

    async addNote(
      user: SessionUser,
      caixaId: string,
      chave: string,
      texto: string,
      ip: string,
    ): Promise<Note> {
      require(user, 'conversas.atender');
      const clean = texto.trim();
      if (!clean || clean.length > 4000)
        throw new AuthError('INVALIDO', 'A nota precisa ter de 1 a 4.000 caracteres.');
      const { note, mentioned } = await db.forCompany(user.empresaId, async (q) => {
        await requireMember(q, user, caixaId);
        const conversa = await conversationId(q, caixaId, chave, user);
        const id = randomUUID();
        const t = ts();
        await q.query(
          'INSERT INTO notas (id, empresa_id, conversa_id, autor_id, texto, criado_em) VALUES ($1, $2, $3, $4, $5, $6)',
          [id, user.empresaId, conversa, user.id, clean, t],
        );
        await q.query('UPDATE conversas SET atualizado_em = $2 WHERE id = $1', [conversa, t]);
        const names = mentionedUsernames(clean);
        let mentioned: Person[] = [];
        if (names.length) {
          // Só quem participa da caixa pode ser mencionado (quem não participa não vê a conversa).
          const { rows } = await q.query<Person>(
            `SELECT u.id, u.nome, u.usuario::text AS usuario
               FROM usuarios u JOIN caixas_membros m ON m.usuario_id = u.id AND m.caixa_id = $1
              WHERE u.ativo AND lower(u.usuario::text) = ANY($2::text[]) AND u.id <> $3
              ORDER BY u.nome`,
            [caixaId, names, user.id],
          );
          mentioned = rows;
          for (const m of rows)
            await q.query('INSERT INTO notas_mencoes (nota_id, usuario_id, empresa_id) VALUES ($1, $2, $3)', [
              id,
              m.id,
              user.empresaId,
            ]);
        }
        // O texto da nota não vai para a trilha (pode ter dado de cliente); só o fato e as menções.
        await audit(q, user.empresaId, user.id, 'conversa.nota', {
          alvo: conversa,
          detalhes: { mencoes: mentioned.length },
          ip,
        });
        const note: Note = {
          id,
          autor: { id: user.id, nome: user.nome, usuario: user.usuario },
          texto: clean,
          mencoes: mentioned,
          criadoEm: new Date(t).getTime(),
          minha: true,
        };
        return { note, mentioned };
      });
      await bus
        .publish({ tipo: 'nota', empresa: user.empresaId, caixa: caixaId, chave })
        .catch(() => undefined);
      if (mentioned.length)
        await bus
          .publish({
            tipo: 'mencao',
            empresa: user.empresaId,
            caixa: caixaId,
            chave,
            para: mentioned.map((m) => m.id),
            autor: user.nome,
          })
          .catch(() => undefined);
      await changed(user, caixaId, chave);
      return note;
    },

    /** Apaga uma nota (só quem escreveu). Fica na trilha. */
    async removeNote(user: SessionUser, notaId: string, ip: string) {
      require(user, 'conversas.atender');
      const where = await db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{ caixa_id: string; chave: string; conversa_id: string }>(
          `DELETE FROM notas n USING conversas c
            WHERE n.id = $1 AND n.autor_id = $2 AND c.id = n.conversa_id
              AND EXISTS (SELECT 1 FROM caixas_membros m WHERE m.caixa_id = c.caixa_id AND m.usuario_id = $2)
           RETURNING c.caixa_id, c.chave, c.id AS conversa_id`,
          [notaId, user.id],
        );
        if (!rows[0]) throw new AuthError('NAO_ENCONTRADO', 'Nota não encontrada (só quem escreveu apaga).');
        await audit(q, user.empresaId, user.id, 'conversa.nota_apagada', { alvo: rows[0].conversa_id, ip });
        return rows[0];
      });
      await bus
        .publish({ tipo: 'nota', empresa: user.empresaId, caixa: where.caixa_id, chave: where.chave })
        .catch(() => undefined);
      await changed(user, where.caixa_id, where.chave);
    },

    /** Menções a mim ainda não lidas, nas caixas em que participo. */
    async mentions(user: SessionUser): Promise<PendingMention[]> {
      require(user, 'email.ler');
      return db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{
          nota_id: string;
          caixa_id: string;
          chave: string;
          texto: string;
          criado_em: Date;
          a_id: string | null;
          a_nome: string | null;
          a_usuario: string | null;
        }>(
          `SELECT n.id AS nota_id, c.caixa_id, c.chave, n.texto, n.criado_em,
                  a.id AS a_id, a.nome AS a_nome, a.usuario::text AS a_usuario
             FROM notas_mencoes nm
             JOIN notas n ON n.id = nm.nota_id
             JOIN conversas c ON c.id = n.conversa_id
             JOIN caixas_membros m ON m.caixa_id = c.caixa_id AND m.usuario_id = nm.usuario_id
             LEFT JOIN usuarios a ON a.id = n.autor_id
            WHERE nm.usuario_id = $1 AND nm.lida_em IS NULL
            ORDER BY n.criado_em DESC
            LIMIT 100`,
          [user.id],
        );
        return rows.map((r) => ({
          notaId: r.nota_id,
          caixa: r.caixa_id,
          chave: r.chave,
          autor: r.a_id ? { id: r.a_id, nome: r.a_nome ?? '', usuario: r.a_usuario ?? '' } : null,
          trecho: r.texto.length > 140 ? `${r.texto.slice(0, 139)}…` : r.texto,
          criadoEm: ms(r.criado_em)!,
        }));
      });
    },
  };
}

/** Rotação da chave mestra: recifra as chaves de dados das caixas da equipe. Roda como dono do banco. */
export async function rotateSharedInboxKeys(q: Queryable, ring: Keyring): Promise<number> {
  const { rows } = await q.query<InboxRow>(`SELECT ${INBOX_COLUMNS} FROM caixas_compartilhadas`);
  let n = 0;
  for (const r of rows) {
    const env = rewrapEnvelope(ring, envelopeOf(r), context(r.id, r.empresa_id));
    if (env.keyId === r.chave_id) continue;
    await q.query('UPDATE caixas_compartilhadas SET chave_dados_cifrada = $2, chave_id = $3 WHERE id = $1', [
      r.id,
      env.wrappedKey,
      env.keyId,
    ]);
    n++;
  }
  return n;
}
