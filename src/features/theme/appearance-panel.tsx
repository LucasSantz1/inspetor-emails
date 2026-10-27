import { MonitorIcon, MoonIcon, SunIcon } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { useAppearanceStore, type EditorTab } from '@/state/appearance-store';
import { ThemeEditor } from './theme-editor';
import { ThemeGallery } from './theme-gallery';
import { CompanyThemeCard } from '@/features/team/company-theme-card';
import { useAuthStore } from '@/state/auth-store';
import { useTheme, type ThemePreference } from './use-theme';

const MODES: { value: ThemePreference; label: string; icon: typeof SunIcon }[] = [
  { value: 'claro', label: 'Claro', icon: SunIcon },
  { value: 'escuro', label: 'Escuro', icon: MoonIcon },
  { value: 'sistema', label: 'Igual ao sistema', icon: MonitorIcon },
];

/** Modo claro/escuro e o tema da empresa (temas prontos, importar, editor com logo e cores). */
export function AppearancePanel() {
  const { tab, editing, openDialog, edit } = useAppearanceStore();
  const { preference, setPreference } = useTheme();
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Modo</h3>
        <div role="radiogroup" aria-label="Modo de cores" className="flex flex-wrap gap-2">
          {MODES.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={preference === value}
              onClick={() => setPreference(value)}
              className={cn(
                'focus-visible:ring-ring flex items-center gap-2 rounded-md border px-3 py-2 text-sm outline-none focus-visible:ring-2',
                preference === value ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-muted',
              )}
            >
              <Icon className="size-4" aria-hidden /> {label}
            </button>
          ))}
        </div>
      </section>
      {useAuthStore.getState().mode === 'login' && <CompanyThemeCard />}
      <section className="space-y-3">
        <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Tema e logo</h3>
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
      </section>
    </div>
  );
}
