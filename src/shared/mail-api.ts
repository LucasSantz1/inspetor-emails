/**
 * Contrato da API de e-mail, compartilhado entre o navegador (só os tipos) e as
 * funções do servidor (tipos + validação em tempo de execução com zod).
 *
 * Importante: no código do navegador, importe apenas com `import type`, para que o
 * zod não entre no pacote do front-end.
 */
import { z } from 'zod';
import './zod-pt.js';

export { MAIL_LIMITS } from './mail-limits.js';

const host = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[a-z0-9.-]+$/i, 'Servidor inválido');

export const serverEndpointSchema = z.object({
  host,
  port: z.number().int().min(1).max(65535),
  /** TLS direto (993/465). Falso = conexão com STARTTLS (143/587). */
  secure: z.boolean(),
  user: z.string().min(1).max(320),
});

/** Protocolo de recebimento. POP3 só tem a caixa de entrada, sem pastas nem "lida" no servidor. */
export const incomingProtocolSchema = z.enum(['imap', 'pop3']);

export const mailAccountConnectionSchema = z.object({
  email: z.string().trim().min(3).max(320),
  /** Como receber. Contas antigas (sem o campo) são IMAP. */
  protocol: incomingProtocolSchema.default('imap'),
  /** Servidor de recebimento (IMAP ou POP3, conforme `protocol`). O nome ficou por compatibilidade. */
  imap: serverEndpointSchema,
  smtp: serverEndpointSchema,
  password: z.string().min(1).max(1024),
  /** Aceitar certificado TLS inválido/autoassinado (desaconselhado). */
  allowInvalidCertificate: z.boolean().default(false),
});

const mailboxPath = z.string().min(1).max(1000);
const uidList = z.array(z.number().int().positive()).min(1).max(500);
/**
 * Nome de uma pasta nova: sem os separadores de caminho (`/`, `.`), sem curingas do IMAP (`*`, `%`)
 * e sem caracteres de controle. Acentos podem (o servidor recebe em UTF-7 modificado).
 */
export const folderName = z
  .string()
  .trim()
  .min(1, 'Dê um nome à pasta.')
  .max(100, 'Nome longo demais (até 100 caracteres).')
  // eslint-disable-next-line no-control-regex -- recusar caracteres de controle é o objetivo
  .refine((v) => !/[/\\.*%"\u0000-\u001f\u007f]/.test(v), 'O nome não pode ter / \\ . * % nem aspas.')
  .refine((v) => v.toUpperCase() !== 'INBOX', 'Esse nome é reservado.');

export const requestSchemas = {
  verify: z.object({ account: mailAccountConnectionSchema }),
  mailboxes: z.object({ account: mailAccountConnectionSchema }),
  sync: z.object({ account: mailAccountConnectionSchema, mailbox: mailboxPath }),
  fetch: z.object({ account: mailAccountConnectionSchema, mailbox: mailboxPath, uids: uidList }),
  action: z.object({
    account: mailAccountConnectionSchema,
    mailbox: mailboxPath,
    uids: uidList,
    action: z.enum(['seen', 'unseen', 'junk', 'trash', 'archive', 'move', 'delete']),
    destination: mailboxPath.optional(),
  }),
  /** Pastas no servidor (como no Thunderbird): criar, renomear e apagar. */
  folder: z.object({
    account: mailAccountConnectionSchema,
    folder: z.discriminatedUnion('do', [
      z.object({ do: z.literal('create'), name: folderName, parent: mailboxPath.optional() }),
      z.object({ do: z.literal('rename'), path: mailboxPath, name: folderName }),
      z.object({ do: z.literal('delete'), path: mailboxPath }),
    ]),
  }),
  send: z.object({
    account: mailAccountConnectionSchema,
    message: z.object({
      fromName: z.string().max(200).optional(),
      to: z.array(z.string().trim().min(3).max(320)).min(1).max(100),
      cc: z.array(z.string().trim().min(3).max(320)).max(100).default([]),
      bcc: z.array(z.string().trim().min(3).max(320)).max(100).default([]),
      subject: z.string().max(998),
      text: z.string().max(1_000_000),
      inReplyTo: z.string().max(998).optional(),
      references: z.array(z.string().max(998)).max(100).optional(),
      attachments: z
        .array(
          z.object({
            filename: z.string().min(1).max(255),
            contentType: z.string().max(255).optional(),
            contentBase64: z.string(),
          }),
        )
        .max(20)
        .default([]),
      /**
       * PRD-10: assinatura com a logo da empresa. `start`/`end` marcam a assinatura dentro do
       * texto; a logo entra como imagem embutida (cid) logo abaixo dela, numa versão HTML gerada
       * no servidor a partir do texto. Nunca link externo.
       */
      signature: z
        .object({
          start: z.number().int().min(0),
          end: z.number().int().min(0),
          logo: z.object({
            contentType: z.enum(['image/png', 'image/jpeg', 'image/gif', 'image/webp']),
            contentBase64: z.string().max(270_000),
          }),
        })
        .optional(),
    }),
  }),
  /** SEG-03: idade de domínios (RDAP). Só nomes de domínio, nunca endereços de e-mail. */
  domainAge: z.object({
    domains: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^(?=.{3,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/, 'domínio inválido'),
      )
      .min(1)
      .max(30),
  }),
} as const;

export type MailOperation = keyof typeof requestSchemas;
export type MailRequest<Op extends MailOperation> = z.input<(typeof requestSchemas)[Op]>;
export type ServerEndpoint = z.infer<typeof serverEndpointSchema>;
export type IncomingProtocol = z.infer<typeof incomingProtocolSchema>;
export type MailAccountConnection = z.input<typeof mailAccountConnectionSchema>;

/**
 * Conta guardada no servidor (PLT-08, login da equipe): o navegador manda só o id e o servidor
 * monta a conexão com o servidor, o usuário e a senha guardados.
 */
export interface ServerAccountRef {
  readonly contaServidor: string;
}
/** Caixa da equipe (PRD-02): também só o id; o servidor confere se a pessoa participa. */
export interface SharedInboxRef {
  readonly caixaServidor: string;
}
export type AccountForRequest = MailAccountConnection | ServerAccountRef | SharedInboxRef;
type WithAccount<T> = T extends { account: unknown }
  ? Omit<T, 'account'> & { account: AccountForRequest }
  : T;
/** Pedido do navegador: a conta pode ir completa (sem login da equipe) ou só pelo id. */
export type ClientMailRequest<Op extends MailOperation> = WithAccount<MailRequest<Op>>;
export type MailAction = MailRequest<'action'>['action'];
export type OutgoingMessage = MailRequest<'send'>['message'];

export type SpecialUse =
  'inbox' | 'junk' | 'trash' | 'sent' | 'drafts' | 'archive' | 'all' | 'flagged' | null;

export interface MailboxInfo {
  readonly path: string;
  readonly name: string;
  readonly delimiter: string;
  readonly specialUse: SpecialUse;
  readonly total: number | null;
  readonly unseen: number | null;
}

export interface RemoteMessageMeta {
  readonly uid: number;
  readonly flags: string[];
  readonly size: number;
  readonly internalDate: string | null;
}

export interface FetchedMessage extends RemoteMessageMeta {
  readonly sourceBase64: string;
  /** Mensagem grande demais: anexos substituídos por marcadores (nomes e tipos preservados). */
  readonly trimmed: boolean;
}

export interface MailResponses {
  verify: { imap: true; smtp: true; mailboxes: MailboxInfo[] };
  mailboxes: { mailboxes: MailboxInfo[] };
  sync: {
    uidValidity: string;
    total: number;
    /** Metadados das mensagens mais recentes (no máximo `SYNC_METADATA_LIMIT`). */
    messages: RemoteMessageMeta[];
    truncated: boolean;
    /**
     * `pop3`: UIDs não seguem a ordem de chegada (a ordem é a da lista) e não há marcadores no
     * servidor. Ausente = IMAP.
     */
    protocol?: IncomingProtocol;
  };
  fetch: { messages: FetchedMessage[]; remaining: number[] };
  action: { done: number; movedTo: string | null };
  /** Pasta criada, renomeada ou apagada; volta a lista nova para a tela. */
  folder: { path: string | null; mailboxes: MailboxInfo[] };
  send: { messageId: string; savedTo: string | null };
  domainAge: { results: DomainAgeResult[] };
}

export interface DomainAgeResult {
  readonly domain: string;
  /** Data de registro (ISO) quando o registro informa. */
  readonly createdAt: string | null;
  /** `desligado`: o servidor está com DOMAIN_AGE_LOOKUP=off. */
  readonly status: 'ok' | 'nao-encontrado' | 'indisponivel' | 'desligado';
}

export type MailErrorCode =
  | 'ACCESS_DENIED'
  /** Login da equipe ligado e a sessão terminou: o app volta para a tela de entrada. */
  | 'LOGIN_REQUIRED'
  | 'TROCAR_SENHA'
  | 'BAD_REQUEST'
  | 'HOST_NOT_ALLOWED'
  | 'AUTH_FAILED'
  | 'CONNECTION_FAILED'
  | 'TLS_FAILED'
  | 'TIMEOUT'
  | 'MAILBOX_NOT_FOUND'
  | 'SEND_FAILED'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'INTERNAL';

export type MailApiResult<T> =
  | { ok: true; data: T }
  /** `ref`: código do erro no registro do servidor (só em erros inesperados ou de conexão). */
  | { ok: false; error: { code: MailErrorCode; message: string; ref?: string } };
