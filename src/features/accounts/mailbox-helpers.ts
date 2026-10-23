import type { Folder } from '@/storage';

/** Mesma regra do servidor (`folderName` em mail-api.ts), para avisar antes de enviar. */
export function folderNameProblem(name: string): string | null {
  const v = name.trim();
  if (!v) return 'Dê um nome à pasta.';
  if (v.length > 100) return 'Nome longo demais (até 100 caracteres).';
  // eslint-disable-next-line no-control-regex
  if (/[/\\.*%"\u0000-\u001f\u007f]/.test(v)) return 'O nome não pode ter / \\ . * % nem aspas.';
  if (v.toUpperCase() === 'INBOX') return 'Esse nome é reservado.';
  return null;
}

/** Nome que aparece para uma pasta (sem o caminho dos pais). */
export const leafTitle = (folder: Folder) => folder.title.split(' / ').at(-1) ?? folder.title;
