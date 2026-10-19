import type { NewMessageInput } from '@/storage';

/** Limite por arquivo — e-mails com anexos grandes raramente passam disso. */
export const MAX_FILE_BYTES = 40 * 1024 * 1024;
const SNIFF_BYTES = 64 * 1024;
const EMAIL_HEADER = /^(from|received|subject|message-id|date|return-path|delivered-to|mime-version):/im;
const IGNORED_NAMES = /^(\.ds_store|thumbs\.db|desktop\.ini)$|^\._/i;

export interface RejectedFile {
  readonly name: string;
  readonly reason: string;
}

export interface PreparedFiles {
  readonly accepted: NewMessageInput[];
  readonly rejected: RejectedFile[];
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Verificação rápida (sem parse completo) de que o arquivo tem cara de e-mail. */
export function looksLikeEmailFile(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, SNIFF_BYTES));
  return EMAIL_HEADER.test(head);
}

export async function prepareFiles(
  files: readonly File[],
  onProgress?: (done: number, total: number) => void,
): Promise<PreparedFiles> {
  const accepted: NewMessageInput[] = [];
  const rejected: RejectedFile[] = [];
  let done = 0;
  for (const file of files) {
    onProgress?.(done++, files.length);
    if (IGNORED_NAMES.test(file.name)) continue;
    if (file.size === 0) {
      rejected.push({ name: file.name, reason: 'arquivo vazio' });
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      rejected.push({ name: file.name, reason: 'maior que 40 MB' });
      continue;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!looksLikeEmailFile(bytes)) {
        rejected.push({ name: file.name, reason: 'não parece um e-mail' });
        continue;
      }
      accepted.push({ fileName: file.name, bytes, sha256: await sha256Hex(bytes) });
    } catch {
      rejected.push({ name: file.name, reason: 'não foi possível ler' });
    }
  }
  onProgress?.(files.length, files.length);
  return { accepted, rejected };
}

/** Coleta arquivos de um "arrastar e soltar", entrando recursivamente em pastas. */
export async function filesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const entries = Array.from(dt.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return Array.from(dt.files ?? []);

  const out: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File | null>((resolve) =>
        (entry as FileSystemFileEntry).file(resolve, () => resolve(null)),
      );
      if (file) out.push(file);
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      let batch: FileSystemEntry[];
      do {
        batch = await new Promise<FileSystemEntry[]>((resolve) =>
          reader.readEntries(resolve, () => resolve([])),
        );
        for (const child of batch) await walk(child);
      } while (batch.length);
    }
  };
  for (const entry of entries) await walk(entry);
  return out;
}
