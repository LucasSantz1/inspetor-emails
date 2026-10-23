import { ZodError } from 'zod';
import {
  requestSchemas,
  type MailApiResult,
  type MailOperation,
  type MailResponses,
} from '../../src/shared/mail-api.js';
import { reportServerError } from '../http/error-log.js';
import { readConfig, type ServerConfig } from './config.js';
import { MailError } from './errors.js';
import { checkAccess } from './guard.js';
import { createRdapLookup, type RdapLookup } from './rdap.js';
import {
  appendToSent,
  applyAction,
  fetchMessages,
  listMailboxes,
  manageFolder,
  syncMailbox,
  withImap,
} from './imap.js';
import { pop3Action, pop3Fetch, pop3Mailboxes, pop3Sync, pop3Unsupported, withPop3 } from './pop3.js';
import { buildMessage, sendMessage, verifySmtp } from './smtp.js';

type Handlers = {
  [Op in MailOperation]: (body: unknown, config: ServerConfig) => Promise<MailResponses[Op]>;
};

const isPop3 = (account: { protocol?: string }) => account.protocol === 'pop3';

let rdap: RdapLookup | null = null;
/** Troca a consulta RDAP (testes). */
export function setRdapLookup(next: RdapLookup | null) {
  rdap = next;
}

const handlers: Handlers = {
  async verify(body, config) {
    const { account } = requestSchemas.verify.parse(body);
    const mailboxes = isPop3(account)
      ? await withPop3(config, account, pop3Mailboxes)
      : await withImap(config, account, listMailboxes);
    await verifySmtp(config, account);
    return { imap: true, smtp: true, mailboxes };
  },
  async mailboxes(body, config) {
    const { account } = requestSchemas.mailboxes.parse(body);
    return {
      mailboxes: isPop3(account)
        ? await withPop3(config, account, pop3Mailboxes)
        : await withImap(config, account, listMailboxes),
    };
  },
  async sync(body, config) {
    const { account, mailbox } = requestSchemas.sync.parse(body);
    if (isPop3(account)) return withPop3(config, account, (c) => pop3Sync(c, mailbox));
    return withImap(config, account, (c) => syncMailbox(c, mailbox));
  },
  async fetch(body, config) {
    const { account, mailbox, uids } = requestSchemas.fetch.parse(body);
    if (isPop3(account)) return withPop3(config, account, (c) => pop3Fetch(c, mailbox, uids));
    return withImap(config, account, (c) => fetchMessages(c, mailbox, uids));
  },
  async action(body, config) {
    const { account, mailbox, uids, action, destination } = requestSchemas.action.parse(body);
    if (isPop3(account)) {
      // Recusa antes de conectar: no POP3 só existe "excluir".
      if (action !== 'delete') throw pop3Unsupported(action);
      return withPop3(config, account, (c) => pop3Action(c, mailbox, uids, action));
    }
    return withImap(config, account, (c) => applyAction(c, mailbox, uids, action, destination));
  },
  async folder(body, config) {
    const { account, folder } = requestSchemas.folder.parse(body);
    if (isPop3(account))
      throw new MailError(
        'BAD_REQUEST',
        'Contas POP3 não têm pastas no servidor. Para criar pastas, configure a conta como IMAP.',
      );
    return withImap(config, account, (c) => manageFolder(c, folder));
  },
  async send(body, config) {
    const { account, message } = requestSchemas.send.parse(body);
    const built = await buildMessage(account, message);
    await sendMessage(config, account, built);
    // POP3 não tem pasta "Enviados" no servidor. No IMAP, salvar é complementar: se falhar, o envio vale.
    const savedTo = isPop3(account)
      ? null
      : await withImap(config, account, (c) => appendToSent(c, built.raw)).catch(() => null);
    return { messageId: built.messageId, savedTo };
  },
  async domainAge(body, config) {
    const { domains } = requestSchemas.domainAge.parse(body);
    if (config.domainAgeLookup === false) {
      return {
        results: domains.map((domain) => ({ domain, createdAt: null, status: 'desligado' as const })),
      };
    }
    rdap ??= createRdapLookup();
    return { results: await rdap(domains) };
  },
};

export const MAIL_OPERATIONS = Object.keys(handlers) as MailOperation[];

export interface HttpResult {
  readonly status: number;
  readonly body: MailApiResult<unknown>;
}

/** Ponto de entrada independente de framework (usado pela Vercel e pelo servidor de desenvolvimento). */
export async function handleMailRequest(
  operation: string,
  method: string,
  body: unknown,
  accessCode: string | undefined,
  config: ServerConfig = readConfig(),
): Promise<HttpResult> {
  try {
    if (method !== 'POST') throw new MailError('BAD_REQUEST', 'Use o método POST.');
    // Object.hasOwn, e não `in`: nomes do protótipo (constructor, toString…) não são operações.
    if (!Object.hasOwn(handlers, operation))
      throw new MailError('BAD_REQUEST', `Operação desconhecida: ${operation.slice(0, 40)}`);
    checkAccess(config, accessCode);
    const data = await handlers[operation as MailOperation](body, config);
    return { status: 200, body: { ok: true, data } };
  } catch (error) {
    if (error instanceof ZodError) {
      const first = error.issues[0];
      return {
        status: 400,
        body: {
          ok: false,
          error: {
            code: 'BAD_REQUEST',
            message: `Dados inválidos${first ? ` em “${first.path.join('.')}”: ${first.message}` : ''}.`,
          },
        },
      };
    }
    const mailError =
      error instanceof MailError ? error : new MailError('INTERNAL', 'Erro inesperado no servidor.');
    // Erros 5xx (inesperados ou de conexão) vão para o registro com um código para o suporte.
    const ref =
      mailError.status >= 500
        ? reportServerError(`mail/${operation.slice(0, 40)}`, error, mailError.code)
        : undefined;
    return {
      status: mailError.status,
      body: {
        ok: false,
        error: { code: mailError.code, message: mailError.message, ...(ref ? { ref } : {}) },
      },
    };
  }
}
