import { useEffect, useState } from 'react';
import { UploadIcon } from 'lucide-react';
import { filesFromDataTransfer } from '@/services/file-intake';
import { useImportFiles } from './use-import';

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

/** Permite soltar arquivos/pastas em qualquer lugar da janela. */
export function DropOverlay() {
  const [active, setActive] = useState(false);
  const importFiles = useImportFiles();

  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setActive(true);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setActive(false);
    };
    const drop = async (e: DragEvent) => {
      if (!hasFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      depth = 0;
      setActive(false);
      await importFiles(await filesFromDataTransfer(e.dataTransfer));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [importFiles]);

  if (!active) return null;
  return (
    <div className="bg-background/80 pointer-events-none fixed inset-0 z-[60] flex items-center justify-center p-6 backdrop-blur-sm">
      <div className="border-primary/60 bg-card flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-12 py-10 text-center shadow-lg">
        <UploadIcon className="text-muted-foreground size-10" />
        <p className="text-lg font-semibold">Solte para analisar</p>
        <p className="text-muted-foreground text-sm">
          Os arquivos serão adicionados à pasta aberta (ou a uma pasta nova).
        </p>
      </div>
    </div>
  );
}
