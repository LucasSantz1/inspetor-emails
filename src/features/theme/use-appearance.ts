import { useEffect } from 'react';
import { THEME_CSS_VARS, logoFor, themeCssVars, type ThemeManifest, type ThemeMode } from '@/themes';
import { selectActiveTheme, useAppearanceStore } from '@/state/appearance-store';
import { useTheme } from './use-theme';

export const APP_NAME = 'Inspetor de E-mails';

/** Tema ativo + modo de tela (claro/escuro) já resolvido. */
export function useActiveAppearance(): { theme: ThemeManifest; mode: ThemeMode } {
  const theme = useAppearanceStore(selectActiveTheme);
  const { resolved } = useTheme();
  return { theme, mode: resolved };
}

function setFavicon(href: string, type: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = Object.assign(document.createElement('link'), { rel: 'icon' });
    document.head.appendChild(link);
  }
  link.href = href;
  link.type = type;
}

/**
 * Aplica o tema ativo na página: variáveis CSS, nome da empresa na aba do navegador e a logo
 * como ícone da aba. As cores de risco nunca são alteradas.
 */
export function useApplyAppearance() {
  const { theme, mode } = useActiveAppearance();
  useEffect(() => {
    const root = document.documentElement;
    for (const name of THEME_CSS_VARS) root.style.removeProperty(name);
    for (const [name, value] of Object.entries(themeCssVars(theme, mode)))
      root.style.setProperty(name, value);

    const brand = theme.brand?.name;
    document.title = brand ? `${brand} · ${APP_NAME}` : APP_NAME;
    const logo = logoFor(theme, mode);
    if (logo) setFavicon(logo, logo.slice(5, logo.indexOf(';')));
    else setFavicon('/favicon.svg', 'image/svg+xml');
  }, [theme, mode]);
}
