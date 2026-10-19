/**
 * Nota de confiança do remetente (SEG-06): de 0 a 100, explicada fator a fator, e o selo verde
 * para remetentes conhecidos. Função pura.
 *
 * O selo é exigente de propósito: SPF e DKIM aprovados, histórico (a pessoa já escreveu para ele
 * ou recebeu pelo menos 2 e-mails antes) e nenhum alerta neste e-mail. Um golpe que imita um
 * cliente nunca ganha selo, porque o endereço dele não tem histórico.
 */
import type { Analysis } from '../analysis/types.js';
import type { SenderHistory } from './sender-history.js';

export type TrustLabel = 'confiavel' | 'provavel' | 'desconhecido' | 'desconfie';

export interface TrustFactor {
  readonly text: string;
  /** Quanto o fator somou (positivo) ou tirou (negativo) da nota. */
  readonly delta: number;
}

export interface TrustScore {
  readonly score: number;
  readonly label: TrustLabel;
  readonly seal: boolean;
  readonly factors: readonly TrustFactor[];
}

export const TRUST_LABELS: Record<TrustLabel, string> = {
  confiavel: 'Confiável',
  provavel: 'Provavelmente confiável',
  desconhecido: 'Desconhecido',
  desconfie: 'Desconfie',
};

const DAY = 86_400_000;
const BASE = 50;
/** A nota não passa disso quando o e-mail foi classificado assim. */
const CAP: Partial<Record<Analysis['level'], number>> = { golpe: 5, suspeito: 25, spam: 40 };

const fmtMonth = (t: number) =>
  new Date(t).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' });

const times = (n: number) => (n === 1 ? '1 vez' : `${n} vezes`);

export function trustScore(analysis: Analysis, history: SenderHistory, now = Date.now()): TrustScore {
  const factors: TrustFactor[] = [];
  const add = (delta: number, text: string) => factors.push({ delta, text });
  const { spf, dkim, dmarc } = analysis.auth;

  // Autenticação registrada pelo servidor que recebeu o e-mail.
  if (dmarc === 'pass') add(15, 'DMARC aprovado: o domínio do remetente confirma o envio.');
  else if (dmarc === 'fail') add(-25, 'DMARC reprovado: o domínio do remetente não reconhece este envio.');
  if (spf === 'pass') add(8, 'SPF aprovado: saiu de um servidor autorizado pelo domínio.');
  else if (spf === 'fail' || spf === 'softfail')
    add(-15, 'SPF reprovado: saiu de um servidor não autorizado.');
  if (dkim === 'pass') add(8, 'DKIM aprovado: a mensagem não foi alterada no caminho.');
  else if (dkim === 'fail') add(-15, 'DKIM reprovado: a assinatura digital não confere.');
  if (!spf && !dkim && !dmarc) add(-5, 'Sem resultado de autenticação (SPF, DKIM, DMARC) no cabeçalho.');

  // Histórico neste navegador.
  if (history.wroteTo > 0) add(20, `Você já escreveu para este endereço (${times(history.wroteTo)}).`);
  if (history.previous > 0) {
    const since = history.firstSeen ? ` desde ${fmtMonth(history.firstSeen)}` : '';
    add(Math.min(20, 4 + history.previous * 2), `Já escreveu ${times(history.previous)}${since}.`);
    if (history.firstSeen && now - history.firstSeen > 90 * DAY) add(5, 'Conhecido há mais de 3 meses.');
  } else if (history.firstTime) {
    if (history.domainPrevious > 0)
      add(-5, `Primeira vez deste endereço (o domínio já escreveu ${times(history.domainPrevious)}).`);
    else add(-15, 'Primeira vez: nem este endereço nem o domínio escreveram antes.');
  }

  if (history.flaggedBefore > 0)
    add(-20, `Já mandou ${times(history.flaggedBefore)} e-mails com alerta (golpe, suspeito ou spam).`);

  // O que o detector achou neste e-mail.
  const danger = analysis.signals.filter((s) => s.tone === 'danger').reduce((n, s) => n + s.points, 0);
  if (danger > 0) add(-Math.min(40, Math.round(danger / 2)), 'Este e-mail tem alertas fortes do detector.');
  if (analysis.level === 'atencao') add(-10, 'Este e-mail pede atenção.');

  let score = factors.reduce((n, f) => n + f.delta, BASE);
  const cap = CAP[analysis.level];
  if (cap !== undefined && score > cap) {
    factors.push({ delta: cap - score, text: 'Classificado como risco: a nota fica limitada.' });
    score = cap;
  }
  score = Math.max(0, Math.min(100, score));

  const seal =
    score >= 80 &&
    spf === 'pass' &&
    dkim === 'pass' &&
    dmarc !== 'fail' &&
    history.flaggedBefore === 0 &&
    analysis.level === 'ok' &&
    (history.wroteTo > 0 || history.previous >= 2);
  const label: TrustLabel =
    score >= 80 ? 'confiavel' : score >= 60 ? 'provavel' : score >= 40 ? 'desconhecido' : 'desconfie';
  return { score, label, seal, factors };
}
