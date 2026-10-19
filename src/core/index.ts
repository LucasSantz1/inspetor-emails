/**
 * API pública do motor. A interface (React) só deve importar a partir daqui,
 * o que permite reorganizar os módulos internos sem quebrar o resto do app.
 */
export { parseEmail, PARSER_VERSION } from './parse-email.js';
export { analyzeEmail, ENGINE_VERSION } from './analysis/engine.js';
export { analyzeBatch, buildBatchContexts } from './analysis/batch.js';
export { RISK_LEVELS, RISK_LEVEL_ORDER, FLAGGED_LEVELS, type RiskLevelInfo } from './analysis/levels.js';
export { DEFAULT_RULES, RULE_LABELS } from './analysis/rules/index.js';
export { THRESHOLDS } from './analysis/classify.js';
export { decodeHeaderValue, getHeader } from './mime/headers.js';
export { formatAddress } from './mime/address.js';
export { inspectDomain, registrableDomain } from './domain/domain.js';
export { hostToUnicode, punycodeDecode } from './domain/punycode.js';
export { findLookalike, visualSkeleton, type LookalikeMatch } from './domain/lookalike.js';
export { normalizeText, stripSubjectPrefixes } from './analysis/text.js';
export { extractImages, parsePix, qrFromText } from './qr/qr.js';
export {
  EMPTY_SUMMARY,
  historyFor,
  isCleanLevel,
  mergeSummaries,
  summarizeFolder,
  type FolderKind,
  type SenderHistory,
  type SenderMessage,
  type SenderStats,
  type SenderSummary,
} from './history/sender-history.js';
export {
  TRUST_LABELS,
  trustScore,
  type TrustFactor,
  type TrustLabel,
  type TrustScore,
} from './history/trust.js';
export type * from './types.js';
export type * from './analysis/types.js';
