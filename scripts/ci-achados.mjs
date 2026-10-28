#!/usr/bin/env node
/**
 * Mostra os achados das ferramentas de segurança como anotações do GitHub Actions (aparecem no
 * pull request, na linha do arquivo) e falha quando há algo a corrigir.
 *
 * Funciona em repositório privado sem a tela de alertas do GitHub (Code Scanning): os relatórios
 * ficam como artefato do teste e os achados aparecem como anotações.
 *
 *   node scripts/ci-achados.mjs sarif   <arquivo.sarif>  [nome]   (CodeQL, Semgrep)
 *   node scripts/ci-achados.mjs gitleaks <relatorio.json>
 *   node scripts/ci-achados.mjs trivy   <relatorio.json> [nome]
 *
 * Nada de segredo é impresso: o gitleaks já roda com --redact e aqui só saem regra, arquivo e linha.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [kind, file, label = kind] = process.argv.slice(2);

/** Texto seguro para anotação (sem quebras nem os separadores do formato). */
const clean = (s) =>
  String(s ?? '')
    .replace(/%/g, '%25')
    .replace(/\r?\n/g, ' ')
    .slice(0, 900);
const prop = (s) => clean(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

function annotate(level, message, where = {}) {
  const parts = [];
  if (where.file) parts.push(`file=${prop(where.file)}`);
  if (where.line) parts.push(`line=${Number(where.line) || 1}`);
  if (where.title) parts.push(`title=${prop(where.title)}`);
  console.log(`::${level}${parts.length ? ` ${parts.join(',')}` : ''}::${clean(message)}`);
}

function read(path) {
  if (!path || !existsSync(path)) {
    annotate(
      'error',
      `${label}: relatório não encontrado (${path ?? 'sem caminho'}). A ferramenta não rodou?`,
    );
    process.exit(1);
  }
  const text = readFileSync(path, 'utf8').trim();
  return text ? JSON.parse(text) : null;
}

let errors = 0;
let warnings = 0;

if (kind === 'sarif') {
  // Um arquivo ou uma pasta de relatórios (o CodeQL grava um por linguagem).
  const runs =
    file && existsSync(file) && statSync(file).isDirectory()
      ? readdirSync(file)
          .filter((f) => f.endsWith('.sarif'))
          .flatMap((f) => read(join(file, f))?.runs ?? [])
      : (read(file)?.runs ?? []);
  for (const run of runs) {
    const rules = new Map((run.tool?.driver?.rules ?? []).map((r) => [r.id, r]));
    for (const r of run.results ?? []) {
      if (r.suppressions?.length) continue;
      const rule = rules.get(r.ruleId);
      const level = r.level ?? rule?.defaultConfiguration?.level ?? 'warning';
      const loc = r.locations?.[0]?.physicalLocation;
      const where = {
        file: loc?.artifactLocation?.uri,
        line: loc?.region?.startLine,
        title: `${label}: ${r.ruleId}`,
      };
      const message = r.message?.text ?? rule?.shortDescription?.text ?? r.ruleId;
      if (level === 'error') {
        errors++;
        annotate('error', message, where);
      } else if (level === 'warning') {
        warnings++;
        annotate('warning', message, where);
      }
    }
  }
} else if (kind === 'gitleaks') {
  const findings = read(file) ?? [];
  for (const f of findings) {
    errors++;
    annotate(
      'error',
      `Possível segredo (${f.RuleID}${f.Commit ? `, commit ${String(f.Commit).slice(0, 8)}` : ''}). Se for dado de teste, troque por um valor que não pareça real ou libere em .gitleaks.toml.`,
      { file: f.File, line: f.StartLine, title: `gitleaks: ${f.RuleID}` },
    );
  }
} else if (kind === 'trivy') {
  const report = read(file);
  for (const result of report?.Results ?? []) {
    for (const v of result.Vulnerabilities ?? []) {
      errors++;
      annotate(
        'error',
        `${v.VulnerabilityID} (${v.Severity}) em ${v.PkgName} ${v.InstalledVersion}${v.FixedVersion ? ` → corrigido em ${v.FixedVersion}` : ''}: ${v.Title ?? ''}`,
        { title: `${label}: ${result.Target}` },
      );
    }
    for (const m of result.Misconfigurations ?? []) {
      if (m.Status && m.Status !== 'FAIL') continue;
      errors++;
      annotate('error', `${m.ID} (${m.Severity}): ${m.Title}. ${m.Resolution ?? ''}`, {
        file: result.Target,
        line: m.CauseMetadata?.StartLine,
        title: `${label}: ${m.ID}`,
      });
    }
  }
} else {
  console.error('Uso: node scripts/ci-achados.mjs <sarif|gitleaks|trivy> <arquivo> [nome]');
  process.exit(2);
}

console.log(`${label}: ${errors} achado(s) a corrigir, ${warnings} aviso(s).`);
process.exit(errors ? 1 : 0);
