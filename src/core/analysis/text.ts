/** Minúsculas e sem acentos — base para comparar palavras-chave. */
export function normalizeText(value: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function findTerms(haystack: string, terms: readonly string[]): string[] {
  return terms.filter((t) => haystack.includes(t));
}

/** Remove prefixos de resposta/encaminhamento e a marca de spam do servidor. */
export function stripSubjectPrefixes(subject: string): string {
  return subject
    .replace(/^\s*\*{3}\s*spam\s*\*{3}\s*/i, '')
    .replace(/^\s*((re|res|enc|fw|fwd|encaminhado|resp)\s*:\s*)+/i, '')
    .trim();
}
