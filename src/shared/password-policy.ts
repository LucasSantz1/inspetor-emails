/**
 * Regras de senha do login (PLT-05), iguais no navegador (aviso na hora) e no servidor (decisão).
 * Segue a OWASP ASVS 5.0 V6: pelo menos 12 caracteres, sem regras de composição forçada, bloqueio
 * das senhas mais comuns e de senhas que contêm o próprio usuário, e-mail ou nome.
 */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

/** As mais usadas no Brasil e no mundo (listas públicas de vazamentos), sem acento e minúsculas. */
const COMMON = new Set([
  '123456789012',
  '1234567890ab',
  'qwertyuiopas',
  'senha1234567',
  'senhasenha12',
  'password1234',
  'passwordpassword',
  'abcdefghijkl',
  'aaaaaaaaaaaa',
  '111111111111',
  '000000000000',
  'iloveyou1234',
  'brasil123456',
  'imobiliaria1',
  'imobiliaria123',
  'corretor1234',
  'mudar123456',
  'mudarsenha123',
  'trocarsenha1',
  'admin1234567',
  'administrador',
  'qwerty123456',
  'q1w2e3r4t5y6',
  '1q2w3e4r5t6y',
  'flamengo1234',
  'corinthians1',
  'palmeiras123',
  'saopaulo1234',
  'gremio123456',
  'vasco1234567',
  'jesus1234567',
  'deusefiel123',
  'amorcomamor1',
  'felicidade12',
  'princesa1234',
  'inspetor1234',
  'inspetordeemails',
  'bemvindo1234',
  'welcome12345',
  'letmein12345',
  'master123456',
  'changeme1234',
]);

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Problema da senha em português, ou null se ela serve. */
export function passwordProblem(
  password: string,
  context: { email?: string; name?: string; user?: string } = {},
): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Use no máximo ${MAX_PASSWORD_LENGTH} caracteres.`;
  const f = fold(password);
  if (COMMON.has(f) || COMMON.has(f.replace(/[^a-z0-9]/g, '')))
    return 'Essa senha está entre as mais usadas. Escolha outra.';
  if (/^(.)\1+$/.test(password)) return 'Não use o mesmo caractere repetido.';
  if (new Set(f).size < 5) return 'Use uma senha mais variada (por exemplo, três ou quatro palavras).';
  const local = fold(context.email?.split('@')[0] ?? '');
  if (local.length >= 4 && f.includes(local)) return 'A senha não pode conter o seu e-mail.';
  const user = fold(context.user?.split('@')[0] ?? '');
  if (user.length >= 4 && f.includes(user)) return 'A senha não pode conter o seu usuário.';
  for (const part of fold(context.name ?? '').split(/\s+/)) {
    if (part.length >= 4 && f.includes(part)) return 'A senha não pode conter o seu nome.';
  }
  return null;
}
