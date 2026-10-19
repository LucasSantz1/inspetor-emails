/**
 * SEG-01 · Precisão do detector medida a cada mudança.
 *
 * - Roda os 500 e-mails rotulados (src/test/corpus) pelo mesmo caminho de uma pasta do app.
 * - Falha se alguma métrica principal piorar mais de 0,5 ponto em relação à linha de base.
 * - `DETECTOR_REPORT=arquivo.md` grava o relatório (a CI publica no resumo do pull request).
 * - `UPDATE_BASELINE=1` grava a nova linha de base (só quando a mudança melhora o detector).
 * - `CORPUS_DIR=pasta` mede também e-mails reais anonimizados em pasta/{golpe,spam,legitimo}/*.eml,
 *   que nunca entram no repositório.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildEml } from '@/test/eml-builder';
import { generateCorpus } from '@/test/corpus/generate';
import { analyzeBatch } from '../analysis/batch.js';
import { parseEmail } from '../parse-email.js';
import {
  computeMetrics,
  HUMAN_LABELS,
  predictedLabel,
  regressions,
  renderReport,
  type DetectorMetrics,
  type HumanLabel,
  type Outcome,
} from './metrics.js';

const BASELINE = join(import.meta.dirname, 'baseline.json');

function evaluate(items: readonly { id: string; group: string; label: HumanLabel; bytes: Uint8Array }[]) {
  const parsed = items.map((i) => parseEmail(i.bytes, `${i.id}.eml`));
  const analyses = analyzeBatch(parsed);
  return items.map<Outcome>((i, n) => ({
    id: i.id,
    group: i.group,
    expected: i.label,
    level: analyses[n]!.level,
  }));
}

describe('qualidade do detector (SEG-01)', () => {
  const corpus = generateCorpus();
  const outcomes = evaluate(corpus.map((s) => ({ ...s, bytes: buildEml(s.eml) })));
  const metrics = computeMetrics(outcomes);
  const misses = outcomes.filter((o) => predictedLabel(o.level) !== o.expected);
  const baseline: DetectorMetrics | null = existsSync(BASELINE)
    ? (JSON.parse(readFileSync(BASELINE, 'utf8')) as DetectorMetrics)
    : null;

  it('o conjunto tem 500 e-mails, nas três classes, gerado sempre igual', () => {
    expect(corpus).toHaveLength(500);
    expect(new Set(corpus.map((s) => s.id)).size).toBe(500);
    for (const l of HUMAN_LABELS) expect(corpus.some((s) => s.label === l)).toBe(true);
    expect(generateCorpus()[123]).toEqual(corpus[123]);
  });

  it('nenhuma métrica principal piora mais de 0,5 ponto', () => {
    const report = renderReport(metrics, baseline, misses);
    if (process.env.DETECTOR_REPORT) writeFileSync(process.env.DETECTOR_REPORT, report);
    if (process.env.UPDATE_BASELINE === '1') {
      writeFileSync(BASELINE, JSON.stringify(metrics, null, 2) + '\n');
      return;
    }
    expect(baseline, 'Sem linha de base: rode com UPDATE_BASELINE=1').not.toBeNull();
    const worse = regressions(baseline!, metrics);
    expect(worse, `O detector piorou:\n${report}`).toEqual([]);
  });

  it('golpes e legítimos ficam dentro do mínimo aceitável', () => {
    // Mínimos absolutos da R0: nenhum alarme em mais de 5% dos legítimos e 90% dos golpes pegos.
    expect(metrics.alarmeFalso).toBeLessThanOrEqual(5);
    expect(metrics.deteccaoGolpe).toBeGreaterThanOrEqual(90);
  });

  const dir = process.env.CORPUS_DIR;
  it.runIf(!!dir)('e-mails reais anonimizados (CORPUS_DIR)', () => {
    const items = HUMAN_LABELS.flatMap((label) => {
      const folder = join(dir!, label);
      if (!existsSync(folder)) return [];
      return readdirSync(folder)
        .filter((f) => !f.startsWith('.'))
        .map((f) => ({ id: f, group: label, label, bytes: new Uint8Array(readFileSync(join(folder, f))) }));
    });
    const real = evaluate(items);
    const report = renderReport(computeMetrics(real), null, []);
    console.warn(`\nE-mails reais (${items.length}):\n${report}`);
    expect(items.length).toBeGreaterThan(0);
  });
});
