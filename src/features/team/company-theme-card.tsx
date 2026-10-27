/**
 * PLT-16 · Tema da empresa: o administrador escolhe um tema (com logo e cores) e ele vale para toda
 * a equipe. Cada pessoa continua escolhendo claro, escuro ou igual ao sistema.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { Building2Icon, Loader2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { selectOwnTheme, useAppearanceStore } from '@/state/appearance-store';
import { useCan } from '@/state/auth-store';
import { useCompanyStore } from '@/state/company-store';

export function CompanyThemeCard() {
  const company = useAppearanceStore((s) => s.company);
  const own = useAppearanceStore(selectOwnTheme);
  const setTheme = useCompanyStore((s) => s.setTheme);
  const canEdit = useCan('empresa.configurar');
  const [busy, setBusy] = useState(false);

  const run = async (theme: typeof own | null, done: string) => {
    setBusy(true);
    try {
      await setTheme(theme);
      toast.success(done);
    } catch (e) {
      toast.error('Não foi possível mudar o tema da empresa', {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusy(false);
    }
  };

  if (!company && !canEdit) return null;
  return (
    <section className="space-y-2 rounded-md border p-3" aria-labelledby="tema-empresa-titulo">
      <h3 id="tema-empresa-titulo" className="flex items-center gap-2 text-sm font-semibold">
        <Building2Icon className="size-4" aria-hidden /> Tema da empresa
      </h3>
      <p className="text-sm">
        {company ? (
          <>
            A empresa usa o tema <strong>{company.name}</strong> para toda a equipe. O modo claro ou escuro
            continua sendo escolha de cada pessoa.
          </>
        ) : (
          'Nenhum tema definido para a empresa: cada pessoa usa o tema que escolher.'
        )}
      </p>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          {(!company || company.id !== own.id || JSON.stringify(company) !== JSON.stringify(own)) && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void run(own, `“${own.name}” agora é o tema da empresa`)}
            >
              {busy && <Loader2Icon className="animate-spin" />} Usar “{own.name}” para toda a equipe
            </Button>
          )}
          {company && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void run(null, 'Tema da empresa retirado')}
            >
              Tirar o tema da empresa
            </Button>
          )}
        </div>
      )}
      {canEdit && company && (
        <p className="text-muted-foreground text-xs">
          Para trocar: escolha ou crie o tema abaixo (vale só para você enquanto isso) e clique em “Usar …
          para toda a equipe”.
        </p>
      )}
    </section>
  );
}
