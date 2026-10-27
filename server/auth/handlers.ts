/**
 * Rotas do login: `/api/auth/<operação>` (PLT-05, PLT-06). Usuário e senha, como um webmail;
 * o administrador cadastra as pessoas e o segundo fator é opcional.
 *
 * Tudo é POST com JSON do próprio site (a guarda de pedidos recusa outro site), menos `status`.
 * A sessão vai num cookie `__Host-` HttpOnly, Secure e SameSite=Strict: o JavaScript da página
 * não lê o token e outro site não consegue usá-lo.
 */
import type { IncomingMessage } from 'node:http';
import { z, ZodError } from 'zod';
import { sameSecret } from '../security/access-gate.js';
import { permissoesDe } from '../../src/shared/permissions.js';
import { mailAccountInputSchema, type MailAccounts } from './mail-accounts.js';
import { crmIntegrationInputSchema, type CrmIntegrations } from './crm-integrations.js';
import { AuthError, TEAM_ROLES, type AuthService, type Cargo, type SessionUser } from './service.js';
import {
  conversationKeySchema,
  conversationStatusSchema,
  sharedInboxInputSchema,
  type SharedInboxes,
} from '../team/shared-inboxes.js';
import type { CompanySettings } from '../team/company-settings.js';

export const SESSION_COOKIE = '__Host-inspetor_sessao';

export interface AuthResult {
  readonly status: number;
  readonly body: unknown;
  /** Cabeçalho Set-Cookie a enviar (login, saída). */
  readonly cookie?: string;
  readonly retryAfter?: number;
}

export function readSessionToken(req: IncomingMessage): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) return part.slice(i + 1).trim() || undefined;
  }
  return undefined;
}

const cookieFor = (token: string, maxAgeSeconds: number) =>
  `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
export const CLEAR_COOKIE = `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

const text = (max: number) => z.string().trim().min(1).max(max);
const password = z.string().min(1).max(200);
const id = z.object({ id: z.string().uuid() });

const schemas = {
  setup: z.object({
    empresa: text(120),
    nome: text(120),
    usuario: text(40),
    senha: password,
    codigo: z.string().max(200),
  }),
  login: z.object({ usuario: text(254), senha: password, codigo: z.string().max(20).optional() }),
  senha: z.object({ atual: password, nova: password }),
  'senha-inicial': z.object({ nova: password }),
  '2fa-confirmar': z.object({ codigo: z.string().max(20) }),
  '2fa-desativar': z.object({ senha: password }),
  'equipe-criar': z.object({
    nome: text(120),
    usuario: text(40),
    cargo: z.enum(TEAM_ROLES as [string, ...string[]]),
    email: z.string().trim().max(254).optional().or(z.literal('')),
  }),
  'equipe-senha': id,
  'equipe-2fa': id,
  'equipe-ativo': z.object({ id: z.string().uuid(), ativo: z.boolean() }),
  'equipe-cargo': z.object({ id: z.string().uuid(), cargo: z.enum(TEAM_ROLES as [string, ...string[]]) }),
  auditoria: z.object({
    usuarioId: z.string().uuid().optional(),
    acao: z
      .string()
      .trim()
      .max(60)
      .regex(/^[a-z_.]*$/)
      .optional(),
    limite: z.number().int().min(1).max(500).optional(),
  }),
  'conta-email-salvar': mailAccountInputSchema,
  'conta-email-remover': id,
  'integracao-crm-salvar': crmIntegrationInputSchema,
  'integracao-crm-remover': id,
  'integracao-crm-chave': z.object({ id: z.string().uuid(), campo: z.string().min(1).max(60) }),
  'caixa-salvar': sharedInboxInputSchema,
  'caixa-remover': id,
  conversas: z.object({ caixa: z.string().uuid() }),
  conversa: z.object({
    caixa: z.string().uuid(),
    chave: conversationKeySchema,
    status: conversationStatusSchema.optional(),
    responsavelId: z.string().uuid().nullable().optional(),
  }),
  'conversa-respondendo': z.object({
    caixa: z.string().uuid(),
    chave: conversationKeySchema,
    ativo: z.boolean(),
  }),
  notas: z.object({ caixa: z.string().uuid(), chave: conversationKeySchema }),
  'nota-criar': z.object({
    caixa: z.string().uuid(),
    chave: conversationKeySchema,
    texto: z.string().max(4000),
  }),
  'nota-apagar': id,
  'empresa-tema': z.object({ tema: z.unknown() }),
} as const;

/** Operações que aceitam corpo maior que o padrão (tema com logo). */
export const LARGE_BODY_OPS: Readonly<Record<string, number>> = { 'empresa-tema': 1_200_000 };

const publicUser = (u: SessionUser) => ({
  id: u.id,
  nome: u.nome,
  usuario: u.usuario,
  email: u.email,
  cargo: u.cargo,
  empresa: u.empresaNome,
  segundoFator: u.segundoFator,
  trocarSenha: u.trocarSenha,
  /** O que a tela pode mostrar; quem decide é o servidor, em cada pedido. */
  permissoes: permissoesDe(u.cargo),
});

const ok = (data: unknown, extra: Partial<AuthResult> = {}): AuthResult => ({
  status: 200,
  body: { ok: true, data },
  ...extra,
});
const fail = (
  status: number,
  code: string,
  message: string,
  extra: Partial<AuthResult> = {},
): AuthResult => ({
  status,
  body: { ok: false, error: { code, message } },
  ...extra,
});

const STATUS: Record<AuthError['code'], number> = {
  CREDENCIAIS: 401,
  SEGUNDO_FATOR: 401,
  BLOQUEADO: 429,
  SENHA_FRACA: 400,
  JA_CONFIGURADO: 409,
  EM_USO: 409,
  PROIBIDO: 403,
  NAO_ENCONTRADO: 404,
  INVALIDO: 400,
};

export interface AuthRequest {
  readonly op: string;
  readonly method: string;
  readonly body: unknown;
  readonly token: string | undefined;
  readonly ip: string;
  /** Código de acesso da instalação (APP_ACCESS_CODE): exigido para criar o primeiro administrador. */
  readonly setupCode: string | null;
  readonly sessionMaxSeconds: number;
  /** Contas de e-mail guardadas no servidor (PLT-08). */
  readonly contas?: MailAccounts;
  /** CRM da empresa (INT-05). */
  readonly integracoes?: CrmIntegrations;
  /** Caixa da equipe e notas (PRD-02, PRD-03). */
  readonly caixas?: SharedInboxes;
  /** Tema e política da empresa (PLT-16, SEC-10). */
  readonly empresa?: CompanySettings;
}

function caixasOf(req: AuthRequest): SharedInboxes {
  if (!req.caixas) throw new AuthError('NAO_ENCONTRADO', 'Caixa da equipe indisponível neste servidor.');
  return req.caixas;
}

function empresaOf(req: AuthRequest): CompanySettings {
  if (!req.empresa) throw new AuthError('NAO_ENCONTRADO', 'Configurações da empresa indisponíveis.');
  return req.empresa;
}

function integracoesOf(req: AuthRequest): CrmIntegrations {
  if (!req.integracoes) throw new AuthError('NAO_ENCONTRADO', 'Integrações no servidor indisponíveis.');
  return req.integracoes;
}

function contasOf(req: AuthRequest): MailAccounts {
  if (!req.contas) throw new AuthError('NAO_ENCONTRADO', 'Contas no servidor indisponíveis.');
  return req.contas;
}

export async function handleAuthRequest(auth: AuthService, req: AuthRequest): Promise<AuthResult> {
  const { op, method, body, ip } = req;
  try {
    if (op === 'status') {
      if (method !== 'GET') return fail(405, 'BAD_REQUEST', 'Use GET.');
      const user = await auth.session(req.token);
      return ok({
        mode: 'login',
        needsSetup: user ? false : await auth.needsSetup(),
        user: user && publicUser(user),
      });
    }
    if (method !== 'POST') return fail(405, 'BAD_REQUEST', 'Use POST.');
    const login = (token: string) =>
      ok({ entrou: true }, { cookie: cookieFor(token, req.sessionMaxSeconds) });

    switch (op) {
      case 'setup': {
        const input = schemas.setup.parse(body);
        if (!req.setupCode || !sameSecret(input.codigo, req.setupCode))
          return fail(403, 'ACCESS_DENIED', 'Código de acesso da instalação incorreto (APP_ACCESS_CODE).');
        return login((await auth.setup(input, ip)).token);
      }
      case 'login':
        return login((await auth.login(schemas.login.parse(body), ip)).token);
    }

    // Daqui em diante, só com sessão.
    const user = await auth.session(req.token);
    if (!user)
      return fail(401, 'LOGIN_REQUIRED', 'Sua sessão terminou. Entre de novo.', { cookie: CLEAR_COOKIE });
    switch (op) {
      case 'logout':
        await auth.logout(user, ip);
        return ok({ saiu: true }, { cookie: CLEAR_COOKIE });
      case 'senha-inicial':
        await auth.firstPassword(user, schemas['senha-inicial'].parse(body).nova, ip);
        return ok({ trocada: true });
    }
    // Com senha temporária, nada além de criar a própria senha ou sair.
    if (user.trocarSenha) return fail(403, 'TROCAR_SENHA', 'Crie a sua senha antes de continuar.');
    switch (op) {
      case 'senha': {
        const { atual, nova } = schemas.senha.parse(body);
        await auth.changePassword(user, atual, nova, ip);
        return ok({ trocada: true });
      }
      case '2fa-iniciar':
        return ok(await auth.totpStart(user));
      case '2fa-confirmar':
        return ok(await auth.totpConfirm(user, schemas['2fa-confirmar'].parse(body).codigo, ip));
      case '2fa-desativar':
        await auth.totpDisable(user, schemas['2fa-desativar'].parse(body).senha, ip);
        return ok({ desativado: true });
      case 'equipe-criar': {
        const input = schemas['equipe-criar'].parse(body);
        return ok(
          await auth.createUser(
            user,
            {
              nome: input.nome,
              usuario: input.usuario,
              cargo: input.cargo as 'admin' | 'corretor',
              email: input.email || undefined,
            },
            ip,
          ),
        );
      }
      case 'equipe-senha':
        return ok(await auth.resetPassword(user, schemas['equipe-senha'].parse(body).id, ip));
      case 'equipe-2fa':
        await auth.resetTwoFactor(user, schemas['equipe-2fa'].parse(body).id, ip);
        return ok({ removido: true });
      case 'equipe':
        return ok(await auth.listUsers(user));
      case 'equipe-ativo': {
        const { id, ativo } = schemas['equipe-ativo'].parse(body);
        await auth.setActive(user, id, ativo, ip);
        return ok({ ativo });
      }
      case 'equipe-cargo': {
        const { id, cargo } = schemas['equipe-cargo'].parse(body);
        await auth.setRole(user, id, cargo as Cargo, ip);
        return ok({ cargo });
      }
      case 'auditoria':
        return ok(await auth.listAudit(user, schemas.auditoria.parse(body ?? {}), ip));
      case 'contas-email':
        return ok(await contasOf(req).list(user));
      case 'conta-email-salvar':
        return ok(await contasOf(req).save(user, schemas['conta-email-salvar'].parse(body), ip));
      case 'conta-email-remover':
        await contasOf(req).remove(user, schemas['conta-email-remover'].parse(body).id, ip);
        return ok({ removida: true });
      case 'integracoes-crm':
        return ok(await integracoesOf(req).list(user));
      case 'integracao-crm-salvar':
        return ok(await integracoesOf(req).save(user, schemas['integracao-crm-salvar'].parse(body), ip));
      case 'integracao-crm-remover':
        await integracoesOf(req).remove(user, schemas['integracao-crm-remover'].parse(body).id, ip);
        return ok({ removida: true });
      case 'integracao-crm-chave': {
        const { id, campo } = schemas['integracao-crm-chave'].parse(body);
        return ok({ valor: await integracoesOf(req).reveal(user, id, campo, ip) });
      }
      case 'caixas':
        return ok(await caixasOf(req).list(user));
      case 'caixa-salvar':
        return ok(await caixasOf(req).save(user, schemas['caixa-salvar'].parse(body), ip));
      case 'caixa-remover':
        await caixasOf(req).remove(user, schemas['caixa-remover'].parse(body).id, ip);
        return ok({ removida: true });
      case 'conversas':
        return ok(await caixasOf(req).conversations(user, schemas.conversas.parse(body).caixa));
      case 'conversa': {
        const { caixa, chave, ...patch } = schemas.conversa.parse(body);
        return ok(await caixasOf(req).update(user, caixa, chave, patch, ip));
      }
      case 'conversa-respondendo': {
        const { caixa, chave, ativo } = schemas['conversa-respondendo'].parse(body);
        return ok(await caixasOf(req).replying(user, caixa, chave, ativo));
      }
      case 'notas': {
        const { caixa, chave } = schemas.notas.parse(body);
        return ok(await caixasOf(req).notes(user, caixa, chave));
      }
      case 'nota-criar': {
        const { caixa, chave, texto } = schemas['nota-criar'].parse(body);
        return ok(await caixasOf(req).addNote(user, caixa, chave, texto, ip));
      }
      case 'nota-apagar':
        await caixasOf(req).removeNote(user, schemas['nota-apagar'].parse(body).id, ip);
        return ok({ apagada: true });
      case 'mencoes':
        return ok(await caixasOf(req).mentions(user));
      case 'empresa':
        return ok(await empresaOf(req).read(user));
      case 'empresa-tema':
        return ok({
          tema: await empresaOf(req).setTheme(user, schemas['empresa-tema'].parse(body).tema ?? null, ip),
        });
      case 'empresa-politica':
        return ok(await empresaOf(req).setPolicy(user, body, ip));
      case 'cofre-situacao':
        return ok(await empresaOf(req).reportVault(user, body));
      case 'cofre-relatorio':
        return ok(await empresaOf(req).compliance(user));
      default:
        return fail(404, 'NOT_FOUND', 'Operação de login desconhecida.');
    }
  } catch (error) {
    if (error instanceof AuthError)
      return fail(
        STATUS[error.code],
        error.code,
        error.message,
        error.retryAfter ? { retryAfter: error.retryAfter } : {},
      );
    if (error instanceof ZodError) return fail(400, 'BAD_REQUEST', 'Dados inválidos.');
    throw error;
  }
}
