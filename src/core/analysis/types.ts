import type { ParsedEmail } from '../types.js';
import type { SenderProfile } from './sender-profile.js';

export type RiskLevel = 'golpe' | 'suspeito' | 'spam' | 'atencao' | 'ok';

/**
 * Categoria do sinal — determina como ele pesa na classificação final.
 * - `phishing`: indício de fraude/falsificação
 * - `spam`: indício de envio em massa indesejado
 * - `caution`: alerta fraco, não decisivo sozinho
 * - `positive` / `info`: apenas informativo (0 ponto)
 */
export type SignalCategory = 'phishing' | 'spam' | 'caution' | 'positive' | 'info';

/** Como o sinal deve ser apresentado. */
export type SignalTone = 'danger' | 'warning' | 'positive' | 'neutral';

/** Trecho a trecho do domínio que imita outro, para destacar a letra trocada (SEG-02). */
export interface SignalHighlight {
  readonly shown: string;
  readonly real: string;
  readonly parts: readonly { readonly shown: string; readonly real: string; readonly changed: boolean }[];
}

export interface Signal {
  readonly ruleId: string;
  readonly category: SignalCategory;
  readonly tone: SignalTone;
  readonly points: number;
  /** Explicação em português simples, pronta para exibir. */
  readonly message: string;
  /** Comparação visual com o domínio verdadeiro, quando a regra encontrou uma imitação. */
  readonly highlight?: SignalHighlight;
}

export interface AuthResults {
  readonly spf: string | null;
  readonly dkim: string | null;
  readonly dmarc: string | null;
}

/** Informações que dependem do conjunto de e-mails analisados juntos (o lote/pasta). */
export interface BatchContext {
  /** Quantos domínios diferentes enviaram a mesma mensagem (0 = não detectado). */
  readonly campaignDomains: number;
}

export const EMPTY_BATCH_CONTEXT: BatchContext = { campaignDomains: 0 };

/**
 * Fatos de fora do e-mail, consultados depois (SEG-03): idade dos domínios em dias, pelo
 * domínio registrável (`exemplo.com.br`). Domínio sem informação simplesmente não aparece.
 */
export interface DomainFacts {
  readonly ageDays: Readonly<Record<string, number>>;
}

export const NO_FACTS: DomainFacts = { ageDays: {} };

export interface RuleContext {
  readonly email: ParsedEmail;
  readonly sender: SenderProfile;
  readonly batch: BatchContext;
  readonly facts: DomainFacts;
  /** Assunto + texto normalizados (minúsculas, sem acentos) para buscas de palavras. */
  readonly normalizedContent: string;
}

/**
 * Uma regra de análise. Para adicionar uma nova verificação, crie um arquivo em
 * `rules/`, exporte um `Rule` e registre-o em `rules/index.ts`.
 */
export interface Rule {
  readonly id: string;
  /** Nome curto (usado nos gráficos de "sinais mais encontrados"). */
  readonly label: string;
  evaluate(ctx: RuleContext): Signal[];
}

export interface Analysis {
  readonly engineVersion: number;
  readonly level: RiskLevel;
  /** 0–100, soma limitada dos pontos dos sinais. */
  readonly score: number;
  readonly signals: readonly Signal[];
  readonly auth: AuthResults;
  readonly serverSpam: { readonly flagged: boolean; readonly score: number | null };
  readonly isBulk: boolean;
}
