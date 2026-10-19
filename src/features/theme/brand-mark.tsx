import { MailSearchIcon } from 'lucide-react';
import { logoFor } from '@/themes';
import { APP_NAME, useActiveAppearance } from './use-appearance';

/**
 * Identificação no topo da barra lateral: a logo e o nome da empresa, quando o tema tem marca;
 * senão, o ícone e o nome do app.
 */
export function BrandMark({ compact = false }: { compact?: boolean }) {
  const { theme, mode } = useActiveAppearance();
  const logo = logoFor(theme, mode);
  const name = theme.brand?.name;
  // Sem logo própria para o escuro, a logo ganha um fundo claro para não sumir.
  const backing = mode === 'dark' && !theme.brand?.logoDark ? 'rounded-md bg-white/90 p-0.5' : '';
  return (
    <div className="flex min-w-0 items-center gap-2">
      {logo ? (
        <img
          src={logo}
          alt={name ? `Logo de ${name}` : 'Logo da empresa'}
          className={`${compact ? 'h-6 max-w-24' : 'h-8 max-w-28 shrink-0'} object-contain ${backing}`}
        />
      ) : (
        <div
          className={
            compact
              ? 'flex size-6 items-center justify-center'
              : 'bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-lg'
          }
        >
          <MailSearchIcon className="size-4" />
        </div>
      )}
      <div className="min-w-0 leading-tight">
        <p className="truncate text-sm font-semibold">{name ?? APP_NAME}</p>
        {!compact && (
          <p className="text-muted-foreground truncate text-xs">
            {name ? APP_NAME : 'Leitura e detecção de golpes'}
          </p>
        )}
      </div>
    </div>
  );
}
