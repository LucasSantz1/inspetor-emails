#!/usr/bin/env node
/**
 * Apoio à publicação de versões (OPS-01).
 *
 *   node scripts/release.mjs check v0.8.0   confere tag × package.json × CHANGELOG
 *   node scripts/release.mjs notes 0.8.0     imprime as notas da versão (seção do CHANGELOG)
 *
 * Sem dependências: roda na CI antes de gerar a imagem.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;

/** "v0.8.0" ou "0.8.0" → "0.8.0"; null se não for versão semântica. */
export function parseVersion(tag) {
  const version = String(tag ?? '')
    .trim()
    .replace(/^v/, '');
  return SEMVER.test(version) ? version : null;
}

/** Versão de teste (0.8.0-rc.1) não recebe a etiqueta "latest". */
export function isPrerelease(version) {
  return SEMVER.exec(version)?.[4] !== undefined;
}

/** Texto da seção "## [versão]" do CHANGELOG, sem o título; null se não existir. */
export function releaseNotes(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = lines.findIndex((l) => new RegExp(`^## \\[${escaped}\\]`).test(l));
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  const body = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
  return body || null;
}

/** Lista de problemas que impedem publicar a versão (vazia = pode publicar). */
export function releaseProblems({ tag, packageVersion, changelog }) {
  const version = parseVersion(tag);
  if (!version) return [`A tag "${tag}" não é uma versão semântica (ex.: v0.8.0).`];
  const problems = [];
  if (version !== packageVersion) {
    problems.push(`A tag é ${version}, mas o package.json diz ${packageVersion}.`);
  }
  if (!releaseNotes(changelog, version)) {
    problems.push(`O CHANGELOG não tem a seção "## [${version}]".`);
  }
  return problems;
}

function main([command, arg]) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const changelog = readFileSync(`${root}CHANGELOG.md`, 'utf8');
  const { version: packageVersion } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));

  if (command === 'check') {
    const problems = releaseProblems({ tag: arg, packageVersion, changelog });
    for (const p of problems) console.error(`✗ ${p}`);
    if (problems.length) process.exit(1);
    console.log(`✓ Versão ${parseVersion(arg)} pronta para publicar.`);
    return;
  }
  if (command === 'notes') {
    const version = parseVersion(arg);
    const notes = version && releaseNotes(changelog, version);
    if (!notes) {
      console.error(`✗ Sem notas para "${arg}" no CHANGELOG.`);
      process.exit(1);
    }
    console.log(notes);
    return;
  }
  console.error('Uso: node scripts/release.mjs check v0.8.0 | notes 0.8.0');
  process.exit(2);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
