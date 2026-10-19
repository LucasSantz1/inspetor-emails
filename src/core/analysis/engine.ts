import type { ParsedEmail } from '../types.js';
import { classify, scoreSignals, THRESHOLDS } from './classify.js';
import { readAuthResults, readServerSpam } from './headers-facts.js';
import { DEFAULT_RULES } from './rules/index.js';
import { buildSenderProfile } from './sender-profile.js';
import { normalizeText } from './text.js';
import {
  EMPTY_BATCH_CONTEXT,
  NO_FACTS,
  type Analysis,
  type BatchContext,
  type DomainFacts,
  type Rule,
  type Signal,
} from './types.js';

/**
 * Versão do motor de análise. Aumente quando regras mudarem de forma relevante —
 * a interface usa isso para saber que análises antigas precisam ser refeitas.
 */
export const ENGINE_VERSION = 6;

export interface AnalyzeOptions {
  readonly batch?: BatchContext;
  readonly facts?: DomainFacts;
  readonly rules?: readonly Rule[];
}

const bySeverity = (a: Signal, b: Signal) => b.points - a.points;

export function analyzeEmail(email: ParsedEmail, options: AnalyzeOptions = {}): Analysis {
  const { batch = EMPTY_BATCH_CONTEXT, rules = DEFAULT_RULES, facts = NO_FACTS } = options;
  const sender = buildSenderProfile(email);
  const ctx = {
    email,
    sender,
    batch,
    facts,
    normalizedContent: normalizeText(`${email.subject} ${email.text}`),
  };

  const signals: Signal[] = [];
  for (const rule of rules) {
    try {
      signals.push(...rule.evaluate(ctx));
    } catch (error) {
      // Uma regra com defeito nunca deve derrubar a análise inteira.
      console.error(`Regra "${rule.id}" falhou`, error);
    }
  }
  signals.sort(bySeverity);

  const serverSpam = readServerSpam(email.headers, email.subject);
  const breakdown = scoreSignals(signals);
  return {
    engineVersion: ENGINE_VERSION,
    level: classify(breakdown, serverSpam.flagged),
    score: Math.min(THRESHOLDS.maxScore, Math.max(0, breakdown.total)),
    signals,
    auth: readAuthResults(email.headers),
    serverSpam,
    isBulk: sender.isBulk,
  };
}
