import { PaletteIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAppearanceStore, type EditorTab } from '@/state/appearance-store';
import { ThemeEditor } from './theme-editor';
import { ThemeGallery } from './theme-gallery';

/** Janela "Aparência": escolher um tema pronto, importar um da comunidade ou criar o da empresa. */
export function AppearanceDialog() {
  const { dialogOpen, tab, editing, closeDialog, openDialog, edit } = useAppearanceStore();
  return (
    <Dialog open={dialogOpen} onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PaletteIcon className="size-5" /> Aparência
          </DialogTitle>
          <DialogDescription>
            Escolha um tema pronto, importe um tema recebido ou crie o tema da sua empresa, com logo e cores.
          </DialogDescription>
        </DialogHeader>
        <Tabs
          value={tab}
          onValueChange={(v) => (v === 'editor' && !editing ? edit() : openDialog(v as EditorTab))}
        >
          <TabsList>
            <TabsTrigger value="temas">Temas</TabsTrigger>
            <TabsTrigger value="editor">Editor</TabsTrigger>
          </TabsList>
          <TabsContent value="temas" className="pt-3">
            <ThemeGallery />
          </TabsContent>
          <TabsContent value="editor" className="pt-3">
            <ThemeEditor />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
