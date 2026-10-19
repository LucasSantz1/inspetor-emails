/**
 * Medição da qualidade do detector (SEG-01) contra um conjunto rotulado por pessoas.
 *
 * O rótulo humano tem três valores, porque é isso que importa para quem lê:
 * - `golpe`: tentativa de fraude (o app precisa alertar: nível golpe ou suspeito);
 * - `spam`: envio em massa indesejado, sem fraude (nível spam);
 * - `legitimo`: mensagem de verdade (normal ou só "atenção", nunca alarme).
 */
import type { RiskLevel } from '../analysis/types.js';

export type HumanLabel = 'golpe' | 'spam' | 'legitimo';

export const HUMAN_LABELS: readonly HumanLabel[] = ['golpe', 'spam', 'legitimo'];

/** Como cada nível do detector conta na comparação com o rótulo humano. */
export function predictedLabel(level: RiskLevel): HumanLabel {
  if (level === 'golpe' || level === 'suspeito') return 'golpe';
  if (level === 'spam') return 'spam';
  return 'legitimo';
}

export interface Outcome {
  readonly id: string;
  readonly group: string;
  readonly expected: HumanLabel;
  readonly level: RiskLevel;
}

export interface DetectorMetrics {
  readonly total: number;
  /** % de mensagens com o rótulo certo (as três classes). */
  readonly acuracia: number;
  /** Dos alertas de golpe, % que eram golpe mesmo. */
  readonly precisaoGolpe: number;
  /** Dos golpes, % que receberam alerta (golpe ou suspeito). */
  readonly deteccaoGolpe: number;
  /** Dos golpes, % classificados no nível máximo ("golpe"). */
  readonly golpeNivelMaximo: number;
  /** Das mensagens legítimas, % que receberam alarme (golpe, suspeito ou spam). */
  readonly alarmeFalso: number;
  readonly precisaoSpam: number;
  readonly deteccaoSpam: number;
  /** Matriz de confusão: esperado → previsto → quantidade. */
  readonly matriz: Readonly<Record<HumanLabel, Readonly<Record<HumanLabel, number>>>>;
}

const pct = (n: number, d: number) => (d === 0 ? 100 : Math.round((n / d) * 10000) / 100);

export function computeMetrics(outcomes: readonly Outcome[]): DetectorMetrics {
  const m = Object.fromEntries(
    HUMAN_LABELS.map((e) => [e, Object.fromEntries(HUMAN_LABELS.map((p) => [p, 0]))]),
  ) as Record<HumanLabel, Record<HumanLabel, number>>;
  let maxLevel = 0;
  for (const o of outcomes) {
    m[o.expected][predictedLabel(o.level)]++;
    if (o.expected === 'golpe' && o.level === 'golpe') maxLevel++;
  }
  const row = (e: HumanLabel) => HUMAN_LABELS.reduce((s, p) => s + m[e][p], 0);
  const col = (p: HumanLabel) => HUMAN_LABELS.reduce((s, e) => s + m[e][p], 0);
  const right = HUMAN_LABELS.reduce((s, l) => s + m[l][l], 0);
  return {
    total: outcomes.length,
    acuracia: pct(right, outcomes.length),
    precisaoGolpe: pct(m.golpe.golpe, col('golpe')),
    deteccaoGolpe: pct(m.golpe.golpe, row('golpe')),
    golpeNivelMaximo: pct(maxLevel, row('golpe')),
    alarmeFalso: pct(m.legitimo.golpe + m.legitimo.spam, row('legitimo')),
    precisaoSpam: pct(m.spam.spam, col('spam')),
    deteccaoSpam: pct(m.spam.spam, row('spam')),
    matriz: m,
  };
}

/** Métricas que travam a CI se piorarem; `maior` = quanto maior, melhor. */
export const GATED_METRICS = [
  { key: 'acuracia', nome: 'Acurácia geral', maior: true },
  { key: 'precisaoGolpe', nome: 'Precisão dos alertas de golpe', maior: true },
  { key: 'deteccaoGolpe', nome: 'Golpes detectados', maior: true },
  { key: 'alarmeFalso', nome: 'Alarme falso em legítimos', maior: false },
  { key: 'deteccaoSpam', nome: 'Spam detectado', maior: true },
] as const satisfies readonly { key: keyof DetectorMetrics; nome: string; maior: boolean }[];

/** Tolerância da Definição de Pronto: nenhuma métrica piora mais de 0,5 ponto. */
export const MAX_DROP_POINTS = 0.5;

export interface Regression {
  readonly nome: string;
  readonly antes: number;
  readonly agora: number;
}

export function regressions(baseline: DetectorMetrics, current: DetectorMetrics): Regression[] {
  const out: Regression[] = [];
  for (const g of GATED_METRICS) {
    const antes = baseline[g.key];
    const agora = current[g.key];
    const piora = g.maior ? antes - agora : agora - antes;
    if (piora > MAX_DROP_POINTS) out.push({ nome: g.nome, antes, agora });
  }
  return out;
}

/** Relatório em Markdown para o resumo da CI e para a documentação. */
export function renderReport(
  current: DetectorMetrics,
  baseline: DetectorMetrics | null,
  misses: readonly Outcome[],
): string {
  const fmt = (n: number) => `${n.toFixed(2).replace('.', ',')}%`;
  const delta = (k: keyof DetectorMetrics) => {
    if (!baseline) return '';
    const d = (current[k] as number) - (baseline[k] as number);
    if (Math.abs(d) < 0.005) return '=';
    return `${d > 0 ? '+' : ''}${d.toFixed(2).replace('.', ',')}`;
  };
  const lines = [
    `## Qualidade do detector · ${current.total} e-mails rotulados`,
    '',
    '| Métrica | Agora | Variação |',
    '| --- | --- | --- |',
    `| Acurácia geral | ${fmt(current.acuracia)} | ${delta('acuracia')} |`,
    `| Precisão dos alertas de golpe | ${fmt(current.precisaoGolpe)} | ${delta('precisaoGolpe')} |`,
    `| Golpes detectados | ${fmt(current.deteccaoGolpe)} | ${delta('deteccaoGolpe')} |`,
    `| Golpes no nível máximo | ${fmt(current.golpeNivelMaximo)} | ${delta('golpeNivelMaximo')} |`,
    `| Alarme falso em legítimos | ${fmt(current.alarmeFalso)} | ${delta('alarmeFalso')} |`,
    `| Precisão do spam | ${fmt(current.precisaoSpam)} | ${delta('precisaoSpam')} |`,
    `| Spam detectado | ${fmt(current.deteccaoSpam)} | ${delta('deteccaoSpam')} |`,
    '',
    '**Matriz de confusão** (linhas: rótulo humano; colunas: resultado do detector)',
    '',
    '| | golpe | spam | legítimo |',
    '| --- | --- | --- | --- |',
    ...HUMAN_LABELS.map(
      (e) =>
        `| ${e === 'legitimo' ? 'legítimo' : e} | ${HUMAN_LABELS.map((p) => current.matriz[e][p]).join(' | ')} |`,
    ),
  ];
  if (misses.length) {
    const byGroup = new Map<string, number>();
    for (const o of misses)
      byGroup.set(
        `${o.group} (${o.expected} → ${o.level})`,
        (byGroup.get(`${o.group} (${o.expected} → ${o.level})`) ?? 0) + 1,
      );
    lines.push('', '**Erros por tipo de mensagem**', '');
    for (const [k, n] of [...byGroup].sort((a, b) => b[1] - a[1])) lines.push(`- ${k}: ${n}`);
  }
  return lines.join('\n') + '\n';
}
