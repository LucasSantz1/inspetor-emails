import { isIP } from 'node:net';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { MAIL_LIMITS, type MailAccountConnection, type OutgoingMessage } from '../../src/shared/mail-api.js';
import type { ServerConfig } from './config.js';
import { MailError, toMailError } from './errors.js';
import { resolveEndpoint } from './guard.js';

export interface BuiltMessage {
  readonly raw: Buffer;
  readonly messageId: string;
  readonly envelope: { from: string; to: string[] };
}

/** Monta a mensagem (MIME) uma única vez: o mesmo conteúdo é enviado e salvo em "Enviados". */
const LOGO_CID = 'logo@inspetor';
const MAX_LOGO_BYTES = 200 * 1024;

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const textToHtml = (s: string) => escapeHtml(s).replace(/\r?\n/g, '<br>\n');

/**
 * Versão HTML do texto com a logo embutida logo depois da assinatura (PRD-10). O HTML sai do
 * próprio texto, escapado: nada do que a pessoa digitou vira marcação.
 */
export function signatureHtml(text: string, end: number, alt: string): string {
  const at = Math.min(Math.max(0, end), text.length);
  const img = `<br>\n<img src="cid:${LOGO_CID}" alt="${escapeHtml(alt)}" style="display:block;max-height:64px;max-width:240px;border:0">`;
  return `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5">${textToHtml(text.slice(0, at))}${img}${textToHtml(text.slice(at))}</body></html>`;
}

export async function buildMessage(
  account: MailAccountConnection,
  message: OutgoingMessage,
): Promise<BuiltMessage> {
  const attachments = (message.attachments ?? []).map((a) => ({
    filename: a.filename,
    contentType: a.contentType,
    content: Buffer.from(a.contentBase64, 'base64'),
  }));
  let html: string | undefined;
  const signature = message.signature;
  if (signature && signature.start <= signature.end && signature.end <= message.text.length) {
    const logo = Buffer.from(signature.logo.contentBase64, 'base64');
    if (logo.length > MAX_LOGO_BYTES)
      throw new MailError('PAYLOAD_TOO_LARGE', 'A logo da assinatura passa de 200 KB.');
    html = signatureHtml(
      message.text,
      signature.end,
      message.fromName ? `Logo de ${message.fromName}` : 'Logo',
    );
    attachments.push({
      filename: `logo.${signature.logo.contentType.split('/')[1]}`,
      contentType: signature.logo.contentType,
      content: logo,
      cid: LOGO_CID,
      contentDisposition: 'inline',
    } as (typeof attachments)[number]);
  }
  const total = attachments.reduce((n, a) => n + a.content.length, 0);
  if (total > MAIL_LIMITS.maxAttachmentsTotalBytes) {
    throw new MailError('PAYLOAD_TOO_LARGE', 'Os anexos passam de 3 MB no total.');
  }
  // disableFileAccess/disableUrlAccess: anexos só entram como conteúdo (base64), nunca como
  // caminho de arquivo do servidor ou URL a baixar — defesa em profundidade contra leitura de
  // arquivos e SSRF caso o formato do pedido mude um dia.
  const composer = new MailComposer({
    disableFileAccess: true,
    disableUrlAccess: true,
    from: message.fromName ? { name: message.fromName, address: account.email } : account.email,
    to: message.to,
    cc: message.cc,
    bcc: message.bcc,
    subject: message.subject,
    text: message.text,
    html,
    inReplyTo: message.inReplyTo,
    references: message.references,
    attachments,
    date: new Date(),
  });
  const mail = composer.compile();
  mail.keepBcc = false;
  const raw = await mail.build();
  const envelope = mail.getEnvelope();
  return {
    raw,
    messageId: mail.messageId(),
    envelope: { from: String(envelope.from), to: envelope.to.map(String) },
  };
}

export async function sendMessage(
  config: ServerConfig,
  account: MailAccountConnection,
  built: BuiltMessage,
): Promise<void> {
  const ep = await resolveEndpoint(config, account.smtp, 'smtp');
  const servername = isIP(ep.servername) ? undefined : ep.servername;
  const transport = nodemailer.createTransport({
    host: ep.address,
    port: ep.port,
    secure: ep.secure,
    requireTLS: !ep.secure && !config.allowPrivateHosts,
    ignoreTLS: !ep.secure && config.allowPrivateHosts,
    name: ep.servername,
    auth: { user: ep.user, pass: account.password },
    tls: { servername, rejectUnauthorized: !account.allowInvalidCertificate, minVersion: 'TLSv1.2' },
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 40_000,
  });
  try {
    await transport.sendMail({ envelope: built.envelope, raw: built.raw });
  } catch (e) {
    throw toMailError(e, 'smtp');
  } finally {
    transport.close();
  }
}

export async function verifySmtp(config: ServerConfig, account: MailAccountConnection): Promise<void> {
  const ep = await resolveEndpoint(config, account.smtp, 'smtp');
  const servername = isIP(ep.servername) ? undefined : ep.servername;
  const transport = nodemailer.createTransport({
    host: ep.address,
    port: ep.port,
    secure: ep.secure,
    requireTLS: !ep.secure && !config.allowPrivateHosts,
    ignoreTLS: !ep.secure && config.allowPrivateHosts,
    name: ep.servername,
    auth: { user: ep.user, pass: account.password },
    tls: { servername, rejectUnauthorized: !account.allowInvalidCertificate, minVersion: 'TLSv1.2' },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
  });
  try {
    await transport.verify();
  } catch (e) {
    throw toMailError(e, 'smtp');
  } finally {
    transport.close();
  }
}
