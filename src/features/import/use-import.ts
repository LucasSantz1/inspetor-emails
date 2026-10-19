import { useCallback } from 'react';
import { toast } from 'sonner';
import { useFoldersStore } from '@/state/folders-store';
import { useViewStore } from '@/state/view-store';
import { pluralize } from '@/lib/format';

/** Importa arquivos e informa o resultado com uma notificação. */
export function useImportFiles() {
  const importFiles = useFoldersStore((s) => s.importFiles);
  const resetView = useViewStore((s) => s.reset);

  return useCallback(
    async (files: readonly File[], target: 'active' | 'new' = 'active') => {
      if (!files.length) return;
      const state = useFoldersStore.getState();
      const active = state.folders.find((f) => f.id === state.activeFolderId);
      // Pastas de contas espelham o servidor: arquivos soltos vão para uma análise nova.
      const folderId = target === 'active' && active && !active.source ? active.id : null;
      if (!folderId) resetView();
      try {
        const r = await importFiles(files, folderId);
        const parts: string[] = [];
        if (r.duplicates.length) parts.push(`${pluralize(r.duplicates.length, 'repetido')} ignorado(s)`);
        if (r.rejected.length) parts.push(`${pluralize(r.rejected.length, 'arquivo')} não reconhecido(s)`);
        if (r.added) {
          toast.success(`${pluralize(r.added, 'e-mail adicionado', 'e-mails adicionados')}`, {
            description: parts.join(' · ') || undefined,
          });
        } else {
          toast.warning('Nenhum e-mail novo foi adicionado', {
            description:
              parts.join(' · ') ||
              r.rejected
                .slice(0, 3)
                .map((x) => `${x.name}: ${x.reason}`)
                .join('; '),
          });
        }
      } catch (e) {
        toast.error('Não foi possível importar os arquivos', {
          description: e instanceof Error ? e.message : String(e),
        });
      }
    },
    [importFiles, resetView],
  );
}
