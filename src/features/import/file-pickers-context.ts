import { createContext, useContext } from 'react';

export type PickTarget = 'active' | 'new';

export interface FilePickers {
  pickFiles(target?: PickTarget): void;
  pickFolder(target?: PickTarget): void;
}

export const FilePickersContext = createContext<FilePickers | null>(null);

export function useFilePickers(): FilePickers {
  const ctx = useContext(FilePickersContext);
  if (!ctx) throw new Error('useFilePickers precisa estar dentro de <FilePickersProvider>');
  return ctx;
}
