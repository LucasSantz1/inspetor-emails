import { useEffect, useSyncExternalStore } from 'react';
import { create } from 'zustand';

export type ThemePreference = 'claro' | 'escuro' | 'sistema';
const STORAGE_KEY = 'inspetor:tema';

function readPreference(): ThemePreference {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'claro' || v === 'escuro' ? v : 'sistema';
  } catch {
    return 'sistema';
  }
}

const useThemeStore = create<{ preference: ThemePreference; setPreference(p: ThemePreference): void }>()(
  (set) => ({
    preference: readPreference(),
    setPreference(preference) {
      try {
        localStorage.setItem(STORAGE_KEY, preference);
      } catch {
        /* armazenamento indisponível: vale só nesta sessão */
      }
      set({ preference });
    },
  }),
);

const media = () => window.matchMedia('(prefers-color-scheme: dark)');
const subscribe = (cb: () => void) => {
  const m = media();
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};

export function useTheme() {
  const { preference, setPreference } = useThemeStore();
  const systemDark = useSyncExternalStore(
    subscribe,
    () => media().matches,
    () => false,
  );
  const resolved: 'light' | 'dark' =
    preference === 'escuro' || (preference === 'sistema' && systemDark) ? 'dark' : 'light';
  return { preference, setPreference, resolved };
}

/** Mantém a classe `dark` do <html> sincronizada com a preferência. */
export function useApplyTheme() {
  const { resolved } = useTheme();
  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolved === 'dark');
  }, [resolved]);
}
