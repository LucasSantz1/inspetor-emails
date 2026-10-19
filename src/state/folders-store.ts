import { create } from 'zustand';
import { EMPTY_SUMMARY, mergeSummaries, type FolderKind, type SenderSummary } from '@/core';
import {
  countLevels,
  inspectFolder,
  type FolderInspection,
  type InspectedEmail,
  type InspectionProgress,
} from '@/services/inspection';
import { domainsToCheck, fetchDomainChecks } from '@/services/domain-age';
import { prepareFiles, type RejectedFile } from '@/services/file-intake';
import {
  accountRepository,
  folderRepository,
  type DomainCheck,
  type Folder,
  type FolderRepository,
} from '@/storage';

export type InspectionStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface ImportSummary {
  readonly folderId: string;
  readonly added: number;
  readonly duplicates: string[];
  readonly rejected: RejectedFile[];
}

interface FoldersState {
  folders: Folder[];
  foldersLoaded: boolean;
  activeFolderId: string | null;

  status: InspectionStatus;
  progress: InspectionProgress | null;
  emails: InspectedEmail[];
  error: string | null;
  /** Operação de importação em andamento (para mostrar progresso). */
  importing: InspectionProgress | null;
  /** Histórico de remetentes de todas as pastas deste navegador (SEG-05). */
  senderDirectory: SenderSummary;

  loadFolders(): Promise<void>;
  openFolder(id: string | null): Promise<void>;
  createFolder(title?: string): Promise<Folder>;
  renameFolder(id: string, title: string): Promise<void>;
  togglePinned(id: string): Promise<void>;
  deleteFolder(id: string): Promise<void>;
  importFiles(files: readonly File[], targetFolderId?: string | null): Promise<ImportSummary>;
  removeEmail(id: string): Promise<void>;
  /** Relê a pasta ativa sem mostrar a tela de carregamento (após sincronizar/agir). */
  refreshActive(): Promise<void>;
  /** Atualização otimista de e-mails já carregados (ex.: marcar como lido). */
  patchEmails(ids: readonly string[], patch: (email: InspectedEmail) => InspectedEmail): void;
}

/** Título padrão para um lote novo, ex.: "Lote de 16/10 às 11:20". */
export function defaultFolderTitle(date = new Date()): string {
  const d = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(date);
  const t = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(date);
  return `Lote de ${d} às ${t}`;
}

const describeError = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Tipo da pasta para o histórico de remetentes. */
export function folderKind(folder: Folder | undefined): FolderKind {
  const use = folder?.source?.specialUse;
  return use === 'sent' ? 'sent' : use === 'junk' ? 'junk' : 'normal';
}

export interface FoldersStoreDeps {
  /** Consulta a idade dos domínios (SEG-03). Sem ela, o app funciona sem esse aviso. */
  readonly lookupDomains?: (domains: readonly string[]) => Promise<Record<string, DomainCheck>>;
  /** Domínios das próprias contas (não precisam de consulta). */
  readonly ownDomains?: () => Promise<string[]>;
}

export function createFoldersStore(repo: FolderRepository, deps: FoldersStoreDeps = {}) {
  let inspectionController: AbortController | null = null;

  return create<FoldersState>()((set, get) => {
    const replaceFolder = (folder: Folder) =>
      set((s) => ({ folders: sortFolders(s.folders.map((f) => (f.id === folder.id ? folder : f))) }));

    /** (Re)lê e analisa a pasta ativa e guarda o resumo de níveis na pasta. */
    const inspectActive = async ({ quiet = false } = {}) => {
      const folderId = get().activeFolderId;
      inspectionController?.abort();
      if (!folderId) {
        set({ status: 'idle', emails: [], progress: null, error: null });
        return;
      }
      const controller = (inspectionController = new AbortController());
      if (!quiet || get().status !== 'ready') set({ status: 'loading', progress: null, error: null });
      try {
        // PLT-03: lê só o que é novo e reaproveita a análise guardada quando nada mudou.
        const kind = folderKind(get().folders.find((f) => f.id === folderId));
        const result = await inspectFolder(repo, folderId, {
          signal: controller.signal,
          onProgress: (progress) => set({ progress }),
          kind,
        });
        if (controller.signal.aborted || get().activeFolderId !== folderId) return;
        set({ emails: result.emails, status: 'ready', progress: null });
        replaceFolder(await repo.updateFolder(folderId, { levelCounts: countLevels(result.emails) }));
        void refreshDirectory(folderId, result);
        void checkDomains(folderId, result, controller.signal);
      } catch (e) {
        if (controller.signal.aborted) return;
        set({ status: 'error', error: describeError(e) });
      }
    };

    /**
     * SEG-05: soma os resumos de remetentes de todas as pastas. A pasta de enviados é resumida em
     * segundo plano se ainda não foi (é dela que vem "você já escreveu para este endereço").
     */
    let directoryRun = 0;
    const refreshDirectory = async (folderId: string, result: FolderInspection) => {
      const run = ++directoryRun;
      try {
        const summaries: SenderSummary[] = [result.senders];
        for (const folder of get().folders) {
          if (folder.id === folderId) continue;
          const kind = folderKind(folder);
          let senders: SenderSummary | undefined;
          const cached = await repo.getAnalyses(folder.id);
          if (cached?.senders && cached.sendersKind === kind) senders = cached.senders;
          else if (kind === 'sent' && folder.messageCount > 0)
            senders = (await inspectFolder(repo, folder.id, { kind })).senders;
          else senders = cached?.senders;
          if (senders) summaries.push(senders);
        }
        if (run === directoryRun) set({ senderDirectory: mergeSummaries(summaries) });
      } catch {
        /* cofre bloqueado ou pasta apagada no meio: fica o diretório anterior */
      }
    };

    /** SEG-03: consulta a idade dos domínios e refaz só a análise (sem reler as mensagens). */
    const checkDomains = async (folderId: string, result: FolderInspection, signal: AbortSignal) => {
      if (!deps.lookupDomains) return;
      try {
        const own = (await deps.ownDomains?.()) ?? [];
        const wanted = domainsToCheck(result.emails, result.domains, own);
        if (!wanted.length) return;
        const found = await deps.lookupDomains(wanted);
        if (!Object.keys(found).length || signal.aborted || get().activeFolderId !== folderId) return;
        const kind = folderKind(get().folders.find((f) => f.id === folderId));
        const again = await inspectFolder(repo, folderId, { signal, domains: found, kind });
        if (signal.aborted || get().activeFolderId !== folderId) return;
        set({ emails: again.emails });
        replaceFolder(await repo.updateFolder(folderId, { levelCounts: countLevels(again.emails) }));
      } catch {
        /* sem a consulta, o app segue com a análise que já mostrou */
      }
    };

    return {
      folders: [],
      foldersLoaded: false,
      activeFolderId: null,
      status: 'idle',
      progress: null,
      emails: [],
      error: null,
      importing: null,
      senderDirectory: EMPTY_SUMMARY,

      async loadFolders() {
        set({ folders: await repo.listFolders(), foldersLoaded: true });
      },

      async openFolder(id) {
        if (id && !get().folders.some((f) => f.id === id)) id = null;
        if (get().activeFolderId === id && get().status !== 'error') return;
        set({ activeFolderId: id, emails: [] });
        await inspectActive();
      },

      async createFolder(title) {
        const folder = await repo.createFolder(title ?? defaultFolderTitle());
        set((s) => ({ folders: sortFolders([folder, ...s.folders]) }));
        return folder;
      },

      async renameFolder(id, title) {
        replaceFolder(await repo.updateFolder(id, { title }));
      },

      async togglePinned(id) {
        const folder = get().folders.find((f) => f.id === id);
        if (folder) replaceFolder(await repo.updateFolder(id, { pinned: !folder.pinned }));
      },

      async deleteFolder(id) {
        await repo.deleteFolder(id);
        set((s) => ({ folders: s.folders.filter((f) => f.id !== id) }));
        if (get().activeFolderId === id) await get().openFolder(null);
      },

      async importFiles(files, targetFolderId) {
        set({ importing: { done: 0, total: files.length } });
        try {
          const prepared = await prepareFiles(files, (done, total) => set({ importing: { done, total } }));
          let folderId = targetFolderId ?? null;
          if (!prepared.accepted.length) {
            return { folderId: folderId ?? '', added: 0, duplicates: [], rejected: prepared.rejected };
          }
          if (!folderId) folderId = (await get().createFolder()).id;
          const result = await repo.addMessages(folderId, prepared.accepted);
          const updated = await repo.getFolder(folderId);
          if (updated) replaceFolder(updated);
          if (get().activeFolderId === folderId) {
            await inspectActive();
          } else {
            await get().openFolder(folderId);
          }
          return {
            folderId,
            added: result.added.length,
            duplicates: result.duplicates,
            rejected: prepared.rejected,
          };
        } finally {
          set({ importing: null });
        }
      },

      async refreshActive() {
        set({ folders: await repo.listFolders() });
        await inspectActive({ quiet: true });
      },

      patchEmails(ids, patch) {
        const wanted = new Set(ids);
        set((s) => ({ emails: s.emails.map((e) => (wanted.has(e.id) ? patch(e) : e)) }));
      },

      async removeEmail(id) {
        await repo.deleteMessage(id);
        const remaining = get().emails.filter((e) => e.id !== id);
        set({ emails: remaining });
        const folderId = get().activeFolderId;
        if (folderId)
          replaceFolder(await repo.updateFolder(folderId, { levelCounts: countLevels(remaining) }));
        // Reanalisa: a detecção de campanhas depende do conjunto completo.
        await inspectActive();
      },
    };
  });
}

function sortFolders(folders: Folder[]): Folder[] {
  return [...folders].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
}

export const useFoldersStore = createFoldersStore(folderRepository, {
  lookupDomains: (domains) => fetchDomainChecks(domains),
  ownDomains: async () =>
    (await accountRepository.listAccounts()).map((a) => a.email.split('@')[1] ?? '').filter(Boolean),
});
