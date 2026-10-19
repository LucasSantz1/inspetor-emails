import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { logoFor, themeCssVars, type ThemeManifest, type ThemeMode } from '@/themes';

/**
 * Miniatura do app com as cores do tema, independente do modo atual da tela.
 * As variáveis CSS valem só dentro dela, então dá para ver o modo escuro estando no claro.
 */
export function ThemePreview({
  theme,
  mode,
  className,
}: {
  theme: ThemeManifest;
  mode: ThemeMode;
  className?: string;
}) {
  const style = themeCssVars(theme, mode, { complete: true }) as CSSProperties;
  const logo = logoFor(theme, mode);
  return (
    <div
      aria-hidden
      style={{ ...style, fontFamily: 'var(--app-font)' }}
      className={cn(
        mode === 'dark' && 'dark',
        'bg-background text-foreground flex overflow-hidden rounded-(--radius) border text-[10px] leading-tight',
        className,
      )}
    >
      <div className="bg-sidebar text-sidebar-foreground border-sidebar-border flex w-[38%] flex-col gap-1 border-r p-1.5">
        <div className="flex min-w-0 items-center gap-1">
          {logo ? (
            <img
              src={logo}
              alt=""
              className={cn(
                'h-3.5 max-w-[60%] object-contain',
                mode === 'dark' && !theme.brand?.logoDark && 'rounded-sm bg-white/90',
              )}
            />
          ) : (
            <span className="bg-primary size-3 shrink-0 rounded-sm" />
          )}
          <span className="truncate font-semibold">{theme.brand?.name ?? 'Inspetor'}</span>
        </div>
        <span className="bg-primary text-primary-foreground rounded-[calc(var(--radius)-4px)] px-1 py-0.5 font-medium">
          Escrever
        </span>
        <span className="bg-sidebar-accent rounded-[calc(var(--radius)-4px)] px-1 py-0.5">Entrada</span>
        <span className="px-1 opacity-80">Spam</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-1.5">
        <div className="bg-card flex items-center justify-between gap-1 rounded-[calc(var(--radius)-2px)] border px-1 py-0.5">
          <span className="truncate">Visita ao apartamento</span>
          <span className="text-muted-foreground shrink-0">10:42</span>
        </div>
        <div className="risk-golpe flex items-center justify-between gap-1 rounded-[calc(var(--radius)-2px)] border border-(--c)/40 bg-(--cs) px-1 py-0.5 text-(--ci)">
          <span className="truncate">Recadastro urgente</span>
          <span className="shrink-0 font-semibold">Golpe</span>
        </div>
        <div className="bg-muted text-muted-foreground rounded-[calc(var(--radius)-2px)] px-1 py-0.5">
          Texto secundário
        </div>
      </div>
    </div>
  );
}
