/**
 * SEC-10: a empresa exige o cofre e este navegador ainda não tem. Antes de continuar, a pessoa cria
 * a senha do cofre (os dados deste navegador passam a ficar cifrados).
 */
import { LogOutIcon, ShieldCheckIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EnableVault } from '@/features/security/security-panel';
import { useAuthStore } from '@/state/auth-store';
import { useCompanyStore } from '@/state/company-store';

export function PolicyGate() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const max = useCompanyStore((s) => s.policy?.bloqueioMaxMin ?? null);
  return (
    <main className="bg-background flex min-h-dvh items-center justify-center p-4">
      <section
        className="bg-card w-full max-w-xl space-y-4 rounded-xl border p-6 shadow-sm"
        aria-labelledby="politica-titulo"
      >
        <div className="flex items-start gap-3">
          <ShieldCheckIcon className="text-primary mt-0.5 size-6 shrink-0" aria-hidden />
          <div className="space-y-1">
            <h1 id="politica-titulo" className="text-lg font-semibold">
              A {user?.empresa ?? 'empresa'} pede o cofre neste navegador
            </h1>
            <p className="text-muted-foreground text-sm">
              É uma regra da empresa para todos da equipe.
              {max ? ` Depois de ativar, o app bloqueia sozinho com no máximo ${max} minutos sem uso.` : ''}
            </p>
          </div>
        </div>
        <EnableVault />
        <div className="flex justify-end border-t pt-3">
          <Button variant="ghost" size="sm" onClick={() => void logout()}>
            <LogOutIcon /> Sair
          </Button>
        </div>
      </section>
    </main>
  );
}
