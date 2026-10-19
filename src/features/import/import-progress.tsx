import { Progress } from '@/components/ui/progress';
import { useFoldersStore } from '@/state/folders-store';

export function ImportProgress() {
  const importing = useFoldersStore((s) => s.importing);
  if (!importing) return null;
  const pct = importing.total ? Math.round((importing.done / importing.total) * 100) : 0;
  return (
    <div
      className="bg-popover fixed right-4 bottom-4 z-50 w-72 rounded-lg border p-4 shadow-lg"
      role="status"
    >
      <p className="mb-2 text-sm font-medium">
        Lendo arquivos… {importing.done} de {importing.total}
      </p>
      <Progress value={pct} />
    </div>
  );
}
