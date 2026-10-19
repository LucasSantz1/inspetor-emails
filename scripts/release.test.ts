import { isPrerelease, parseVersion, releaseNotes, releaseProblems } from './release.mjs';

const CHANGELOG = `# Histórico

## [Não lançado]

Nada ainda.

## [0.8.0] · 2026-10-19

### Adicionado

- Imagem publicada.

## [0.7.0] · 2026-10-18

- Segurança.
`;

describe('publicação de versões', () => {
  it('lê só versões semânticas', () => {
    expect(parseVersion('v0.8.0')).toBe('0.8.0');
    expect(parseVersion('1.2.3-rc.1')).toBe('1.2.3-rc.1');
    expect(parseVersion('v0.8')).toBeNull();
    expect(parseVersion('latest')).toBeNull();
    expect(parseVersion('v01.2.3')).toBeNull();
  });

  it('versão de teste não vira "latest"', () => {
    expect(isPrerelease('0.8.0')).toBe(false);
    expect(isPrerelease('0.8.0-rc.1')).toBe(true);
  });

  it('extrai as notas da seção certa do CHANGELOG', () => {
    expect(releaseNotes(CHANGELOG, '0.8.0')).toBe('### Adicionado\n\n- Imagem publicada.');
    expect(releaseNotes(CHANGELOG, '0.7.0')).toBe('- Segurança.');
    expect(releaseNotes(CHANGELOG, '0.9.0')).toBeNull();
    // "0.8.0" não pode casar com "0x8x0" (ponto escapado).
    expect(releaseNotes('## [0x8x0]\n\ntexto', '0.8.0')).toBeNull();
  });

  it('recusa tag diferente do package.json ou sem CHANGELOG', () => {
    expect(releaseProblems({ tag: 'v0.8.0', packageVersion: '0.8.0', changelog: CHANGELOG })).toEqual([]);
    expect(releaseProblems({ tag: 'v0.8.1', packageVersion: '0.8.0', changelog: CHANGELOG })).toHaveLength(2);
    expect(releaseProblems({ tag: 'main', packageVersion: '0.8.0', changelog: CHANGELOG })[0]).toMatch(
      /não é uma versão/,
    );
  });

  it('o CHANGELOG do repositório tem a versão do package.json', async () => {
    const { readFileSync } = await import('node:fs');
    const changelog = readFileSync('CHANGELOG.md', 'utf8');
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    expect(releaseProblems({ tag: `v${version}`, packageVersion: version, changelog })).toEqual([]);
  });
});
