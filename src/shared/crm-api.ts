/**
 * Contrato da API de integrações (/api/crm/*). Como em `mail-api.ts`, o navegador importa
 * só os tipos (`import type`), para o zod não entrar no pacote do front-end.
 */
import { z } from 'zod';
import './zod-pt.js';
import type { CrmCapability, CrmContact, CrmProperty } from './crm-providers.js';

const value = z.string().max(8000);
/** Campos de uma integração: nomes curtos e poucos (o pedido não cresce sem limite). */
const fieldMap = z
  .record(z.string().max(60), value)
  .refine((o) => Object.keys(o).length <= 50, 'Campos demais na integração.');

export const crmConnectionSchema = z.object({
  provider: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9-]+$/),
  /** Campos comuns (endereços, nomes). */
  settings: fieldMap.default({}),
  /**
   * Chaves e tokens de uma integração deste navegador. Chegam a cada pedido e não são gravados.
   * Com o CRM da empresa (INT-05), ficam no servidor e o pedido traz só `integracaoServidor`.
   */
  secrets: fieldMap.default({}),
  /** Id da integração guardada no servidor (INT-05). O servidor monta a conexão com os dados de lá. */
  integracaoServidor: z.string().uuid().optional(),
  /** Teste do formulário: segredos guardados que o administrador quer apagar. */
  limparSegredos: z.array(z.string().max(60)).max(30).optional(),
});

export const propertyQuerySchema = z.object({
  text: z.string().trim().max(200).default(''),
  purpose: z.enum(['qualquer', 'venda', 'aluguel']).default('qualquer'),
  minBedrooms: z.number().int().min(0).max(50).optional(),
  maxPrice: z.number().positive().max(1e11).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

export const crmRequestSchemas = {
  test: z.object({ connection: crmConnectionSchema }),
  contacts: z.object({ connection: crmConnectionSchema, query: z.string().trim().min(2).max(200) }),
  properties: z.object({ connection: crmConnectionSchema, query: propertyQuerySchema }),
  lead: z.object({
    connection: crmConnectionSchema,
    lead: z.object({
      name: z.string().trim().min(1).max(120),
      email: z.string().trim().min(3).max(320),
      phone: z.string().trim().max(40).optional(),
      /** F = pessoa física, J = pessoa jurídica (ImobiBrasil). */
      personType: z.enum(['F', 'J']).optional(),
      message: z.string().trim().max(4000),
      propertyCode: z.string().trim().max(60).optional(),
    }),
  }),
  /**
   * ImobiBrasil: troca o login e a senha do acesso administrador do CRM por um token da API.
   * A senha passa só neste pedido; não é guardada nem no servidor nem no navegador.
   */
  'imobibrasil-token': z.object({
    login: z.string().trim().min(1).max(200),
    password: z.string().min(1).max(200),
  }),
} as const;

export type CrmOperation = keyof typeof crmRequestSchemas;
export type CrmRequest<Op extends CrmOperation> = z.input<(typeof crmRequestSchemas)[Op]>;
export type CrmConnection = z.input<typeof crmConnectionSchema>;

export interface CrmResponses {
  test: {
    capabilities: CrmCapability[];
    /** Resumo legível, ex.: “312 imóveis no XML”. */
    message: string;
  };
  contacts: { contacts: CrmContact[] };
  properties: { properties: CrmProperty[]; total: number };
  lead: { message: string };
  'imobibrasil-token': {
    token: string;
    /** Validade lida do próprio token (JWT), em ms; null quando o token não informa. */
    expiresAt: number | null;
  };
}

export type CrmErrorCode =
  | 'ACCESS_DENIED'
  | 'BAD_REQUEST'
  | 'HOST_NOT_ALLOWED'
  | 'AUTH_FAILED'
  | 'CONNECTION_FAILED'
  | 'TIMEOUT'
  | 'BAD_RESPONSE'
  | 'NOT_SUPPORTED'
  | 'RATE_LIMITED'
  | 'PAYLOAD_TOO_LARGE'
  | 'INTERNAL';

export type CrmApiResult<T> =
  { ok: true; data: T } | { ok: false; error: { code: CrmErrorCode; message: string; ref?: string } };
