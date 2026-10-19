import type { Rule } from '../types.js';
import {
  attachmentsRule,
  bankChangeRule,
  campaignRule,
  dataLureRule,
  documentLureRule,
  filePasswordRule,
  linksRule,
  machineGeneratedRule,
  urgencyRule,
} from './content-rules.js';
import { lookalikeDomainRule } from './lookalike-rule.js';
import { newDomainRule } from './new-domain-rule.js';
import { qrCodeRule } from './qr-rule.js';
import {
  authenticationRule,
  brandImpersonationRule,
  displayNameSpoofRule,
  internationalDomainRule,
  routingRule,
  serverSpamRule,
  throwawayDomainRule,
} from './sender-rules.js';

/**
 * Registro de regras ativas, na ordem de avaliação.
 * Para adicionar uma verificação: crie o `Rule`, importe aqui e acrescente na lista.
 */
export const DEFAULT_RULES: readonly Rule[] = [
  serverSpamRule,
  authenticationRule,
  displayNameSpoofRule,
  brandImpersonationRule,
  internationalDomainRule,
  lookalikeDomainRule,
  newDomainRule,
  qrCodeRule,
  throwawayDomainRule,
  routingRule,
  linksRule,
  dataLureRule,
  documentLureRule,
  filePasswordRule,
  bankChangeRule,
  urgencyRule,
  machineGeneratedRule,
  attachmentsRule,
  campaignRule,
];

export const RULE_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  DEFAULT_RULES.map((r) => [r.id, r.label]),
);
