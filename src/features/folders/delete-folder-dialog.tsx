import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { pluralize } from '@/lib/format';
import type { Folder } from '@/storage';

interface Props {
  folder: Folder | null;
  onOpenChange(open: boolean): void;
  onConfirm(folder: Folder): void;
}

export function DeleteFolderDialog({ folder, onOpenChange, onConfirm }: Props) {
  return (
    <AlertDialog open={!!folder} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir a pasta “{folder?.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {folder && pluralize(folder.messageCount, 'e-mail', 'e-mails')} serão removidos deste navegador.
            Os arquivos originais no seu computador ou servidor não são afetados. Esta ação não pode ser
            desfeita.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={() => folder && onConfirm(folder)}>Excluir pasta</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
