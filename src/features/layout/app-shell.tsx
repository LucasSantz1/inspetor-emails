import { useState, type ReactNode } from 'react';
import { MenuIcon, SettingsIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { FolderSidebar } from '@/features/folders/folder-sidebar';
import { BrandMark } from '@/features/theme/brand-mark';
import { useSettingsStore } from '@/state/settings-store';

/** Layout principal: barra lateral fixa no desktop, gaveta no celular. */
export function AppShell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className="flex h-full">
      <aside className="border-sidebar-border hidden w-72 shrink-0 border-r md:block">
        <FolderSidebar />
      </aside>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-80 p-0">
          <SheetTitle className="sr-only">Pastas</SheetTitle>
          <SheetDescription className="sr-only">Histórico de análises salvas</SheetDescription>
          <FolderSidebar onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b px-3 py-2 md:hidden">
          <Button variant="ghost" size="icon" aria-label="Abrir pastas" onClick={() => setMobileOpen(true)}>
            <MenuIcon />
          </Button>
          <BrandMark compact />
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto"
            aria-label="Configurações"
            onClick={() => useSettingsStore.getState().openSettings()}
          >
            <SettingsIcon />
          </Button>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
