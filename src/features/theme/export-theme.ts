import { toast } from 'sonner';
import { downloadText } from '@/services/export';
import { useAppearanceStore } from '@/state/appearance-store';
import type { ThemeManifest } from '@/themes';

/** Baixa o tema como arquivo .json, pronto para enviar a outra pessoa ou à comunidade. */
export function exportThemeFile(theme: ThemeManifest) {
  const json = useAppearanceStore.getState().exportTheme(theme.id);
  if (!json) return;
  downloadText(json, `${theme.id}.inspetor-tema.json`, 'application/json');
  toast.success('Tema exportado', { description: 'Envie o arquivo para quem quiser usar o mesmo visual.' });
}
