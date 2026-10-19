import { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckIcon,
  DownloadIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  UploadIcon,
} from 'lucide-react';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { allThemes, useAppearanceStore } from '@/state/appearance-store';
import type { CatalogTheme, ThemeOrigin } from '@/themes';
import { exportThemeFile } from './export-theme';
import { ThemePreview } from './theme-preview';
import { useTheme } from './use-theme';

const ORIGIN_LABEL: Record<ThemeOrigin, string> = {
  app: 'Do app',
  comunidade: 'Comunidade',
  meu: 'Seu tema',
};
const MAX_IMPORT_BYTES = 1024 * 1024;

function ThemeCard({ item, active }: { item: CatalogTheme; active: boolean }) {
  const { theme, origin } = item;
  const { resolved } = useTheme();
  const { setActive, edit, removeTheme } = useAppearanceStore();
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="relative">
      <button
        type="button"
        onClick={() => setActive(theme.id)}
        aria-pressed={active}
        className={cn(
          'focus-visible:ring-ring hover:bg-accent/40 flex w-full flex-col gap-2 rounded-lg border p-2 text-left transition-colors outline-none focus-visible:ring-2',
          active && 'border-primary ring-primary/30 ring-2',
        )}
      >
        <ThemePreview theme={theme} mode={resolved} className="h-20 w-full" />
        <div className="flex min-w-0 items-start justify-between gap-2 pr-7">
          <div className="min-w-0">
            <p className="flex items-center gap-1 truncate text-sm font-medium">
              {active && <CheckIcon className="text-primary size-3.5 shrink-0" aria-label="Em uso" />}
              {theme.name}
            </p>
            <p className="text-muted-foreground truncate text-xs">
              {ORIGIN_LABEL[origin]}
              {theme.author && origin !== 'app' ? ` · ${theme.author}` : ''}
            </p>
          </div>
          {theme.brand?.logo && <Badge variant="outline">com logo</Badge>}
        </div>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute right-2 bottom-2"
            aria-label={`Ações do tema ${theme.name}`}
          >
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => edit(theme.id)}>
            <PencilIcon /> {origin === 'meu' ? 'Editar' : 'Personalizar uma cópia'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => exportThemeFile(theme)}>
            <DownloadIcon /> Exportar arquivo
          </DropdownMenuItem>
          {origin === 'meu' && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
                <Trash2Icon /> Excluir
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir o tema “{theme.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Ele sai deste navegador. Se ainda não exportou, a logo e as cores serão perdidas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => removeTheme(theme.id)}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

/** Galeria: temas do app, da comunidade e da pessoa, com importação de arquivo. */
export function ThemeGallery() {
  const { activeId, custom, edit, importTheme } = useAppearanceStore();
  const input = useRef<HTMLInputElement>(null);
  const themes = allThemes(custom);
  const groups: [string, CatalogTheme[]][] = [
    ['Temas do app', themes.filter((t) => t.origin === 'app')],
    ['Da comunidade', themes.filter((t) => t.origin === 'comunidade')],
    ['Seus temas', themes.filter((t) => t.origin === 'meu')],
  ];

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      toast.error('Arquivo grande demais', { description: 'Um tema tem no máximo 1 MB.' });
      return;
    }
    const result = importTheme(await file.text());
    if (!result.ok) {
      toast.error('Não foi possível importar o tema', { description: result.errors.join(' ') });
      return;
    }
    toast.success(`Tema “${result.theme.name}” importado e em uso`, {
      description: result.warnings.length ? result.warnings.join(' ') : undefined,
    });
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => edit()}>
          <PlusIcon /> Criar tema a partir do atual
        </Button>
        <Button variant="outline" onClick={() => input.current?.click()}>
          <UploadIcon /> Importar tema (.json)
        </Button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      {groups.map(([title, items]) => (
        <section key={title} className="grid gap-2" aria-label={title}>
          <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{title}</h3>
          {items.length ? (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => (
                <ThemeCard key={item.theme.id} item={item} active={item.theme.id === activeId} />
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground rounded-lg border border-dashed p-3 text-sm">
              Nenhum ainda. Crie um tema com a logo da sua empresa ou importe um arquivo recebido.
            </p>
          )}
        </section>
      ))}
    </div>
  );
}
