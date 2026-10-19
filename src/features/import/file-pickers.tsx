import { useCallback, useMemo, useRef, type ReactNode } from 'react';
import { FilePickersContext, type FilePickers, type PickTarget } from './file-pickers-context';
import { useImportFiles } from './use-import';

/** Inputs de arquivo ocultos compartilhados por todos os botões "Adicionar arquivos". */
export function FilePickersProvider({ children }: { children: ReactNode }) {
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<PickTarget>('active');
  const importFiles = useImportFiles();

  const onChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const input = e.currentTarget;
      const files = Array.from(input.files ?? []);
      await importFiles(files, targetRef.current);
      input.value = '';
    },
    [importFiles],
  );

  const api = useMemo<FilePickers>(
    () => ({
      pickFiles(target = 'active') {
        targetRef.current = target;
        filesRef.current?.click();
      },
      pickFolder(target = 'active') {
        targetRef.current = target;
        folderRef.current?.click();
      },
    }),
    [],
  );

  return (
    <FilePickersContext.Provider value={api}>
      {children}
      <input ref={filesRef} type="file" multiple hidden onChange={onChange} data-testid="input-arquivos" />
      <input
        ref={folderRef}
        type="file"
        multiple
        hidden
        onChange={onChange}
        data-testid="input-pasta"
        {...({ webkitdirectory: '' } as Record<string, string>)}
      />
    </FilePickersContext.Provider>
  );
}
