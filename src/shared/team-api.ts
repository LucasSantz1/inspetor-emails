/**
 * Tipos da caixa da equipe (PRD-02), das notas (PRD-03), do tema da empresa (PLT-16) e da
 * política do cofre (SEC-10), iguais no servidor e no navegador.
 */
import type { ServerEndpoint } from './mail-api.js';

export interface Person {
  readonly id: string;
  readonly nome: string;
  readonly usuario: string;
}

export type ConversationStatus = 'novo' | 'andamento' | 'resolvido';

export const CONVERSATION_STATUS_LABEL: Record<ConversationStatus, string> = {
  novo: 'Novo',
  andamento: 'Em andamento',
  resolvido: 'Resolvido',
};

/** O que o navegador vê de uma caixa da equipe (sem senha). */
export interface StoredSharedInbox {
  readonly id: string;
  readonly rotulo: string;
  readonly nomeExibicao: string;
  readonly email: string;
  readonly imap: ServerEndpoint;
  readonly smtp: ServerEndpoint;
  readonly allowInvalidCertificate: boolean;
  readonly signature: { text: string; withLogo: boolean } | null;
  readonly membros: Person[];
  /** Quem pediu participa? (Administrador e gestor veem todas para configurar.) */
  readonly participo: boolean;
  readonly atualizadoEm: number;
}

export interface SharedInboxInput {
  readonly id?: string;
  readonly rotulo: string;
  readonly nomeExibicao: string;
  readonly email: string;
  readonly imap: ServerEndpoint;
  readonly smtp: ServerEndpoint;
  readonly allowInvalidCertificate: boolean;
  readonly signature?: { text: string; withLogo: boolean } | null;
  readonly password?: string;
  readonly membros: readonly string[];
}

export interface ConversationState {
  readonly chave: string;
  readonly status: ConversationStatus;
  readonly statusEm: number | null;
  readonly statusPor: Person | null;
  readonly responsavel: Person | null;
  readonly ultimaResposta: { readonly por: Person | null; readonly em: number } | null;
  /** Outra pessoa com a resposta aberta agora. */
  readonly respondendo: Person | null;
  readonly notas: number;
  readonly mencoesNaoLidas: number;
  readonly atualizadoEm: number;
}

export interface Note {
  readonly id: string;
  readonly autor: Person | null;
  readonly texto: string;
  readonly mencoes: Person[];
  readonly criadoEm: number;
  readonly minha: boolean;
}

export interface PendingMention {
  readonly notaId: string;
  readonly caixa: string;
  readonly chave: string;
  readonly autor: Person | null;
  readonly trecho: string;
  readonly criadoEm: number;
}

export interface VaultPolicy {
  readonly exigirCofre: boolean;
  /** Minutos; null = a pessoa escolhe (inclusive "nunca"). */
  readonly bloqueioMaxMin: number | null;
  readonly atualizadoEm: number | null;
}

export type Compliance = 'cumpre' | 'nao-cumpre' | 'sem-registro';

export interface ComplianceRow {
  readonly id: string;
  readonly nome: string;
  readonly usuario: string;
  readonly situacao: Compliance;
  readonly navegadores: {
    readonly navegador: string;
    readonly cofre: boolean;
    readonly bloqueioMin: number;
    readonly cumpre: boolean;
    readonly informadoEm: number;
    /** Sem uso há mais de uma semana: aparece, mas não conta para a situação. */
    readonly antigo: boolean;
  }[];
}

/** Um navegador cumpre a política? (Mesma regra no servidor e na tela.) */
export function deviceComplies(
  policy: Pick<VaultPolicy, 'exigirCofre' | 'bloqueioMaxMin'>,
  d: { cofre: boolean; bloqueioMin: number },
): boolean {
  if (policy.exigirCofre && !d.cofre) return false;
  if (policy.bloqueioMaxMin !== null && d.cofre)
    return d.bloqueioMin > 0 && d.bloqueioMin <= policy.bloqueioMaxMin;
  return true;
}
