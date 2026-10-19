import { useMemo } from 'react';
import { CopyIcon, DownloadIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { copyToClipboard } from '@/lib/clipboard';
import { buildFlaggedList, downloadText, safeFileName } from '@/services/export';
import type { InspectedEmail } from '@/services/inspection';

interface Props {
  open: boolean;
  onOpenChange(open: boolean): void;
  emails: readonly InspectedEmail[];
  title: string;
}

export function FlaggedListDialog({ open, onOpenChange, emails, title }: Props) {
  const text = useMemo(() => (open ? buildFlaggedList(emails) : ''), [open, emails]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Arquivos de golpe, suspeitos e spam</DialogTitle>
          <DialogDescription>Nomes exatos dos arquivos, agrupados por classificação.</DialogDescription>
        </DialogHeader>
        <textarea
          readOnly
          value={text}
          aria-label="Lista de arquivos"
          className="bg-muted/40 focus-visible:ring-ring h-80 w-full resize-none rounded-md border p-3 font-mono text-xs whitespace-pre outline-none focus-visible:ring-2"
          onFocus={(e) => e.currentTarget.select()}
        />
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => downloadText(text, `${safeFileName(title)}-suspeitos.txt`)}
          >
            <DownloadIcon /> Baixar .txt
          </Button>
          <Button onClick={() => copyToClipboard(text, 'Lista copiada')}>
            <CopyIcon /> Copiar tudo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
