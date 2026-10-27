/**
 * SEC-10 · Política do cofre: o administrador exige o cofre e um tempo máximo de bloqueio; o
 * administrador e o gestor veem quem cumpre. Quem não cumpre não é bloqueado pelo relatório: o
 * próprio app pede o cofre no próximo acesso.
 */
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2Icon,
  CircleHelpIcon,
  Loader2Icon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatShortDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { authApi } from '@/services/auth/auth-api';
import type { ComplianceRow, VaultPolicy } from '@/shared/team-api';
import { useCan } from '@/state/auth-store';
import { useCompanyStore } from '@/state/company-store';

const MAX_OPTIONS = [5, 15, 30, 60] as const;

const SITUACAO = {
  cumpre: { label: 'Cumpre', icon: CheckCircle2Icon, cls: 'risk-ok' },
  'nao-cumpre': { label: 'Não cumpre', icon: TriangleAlertIcon, cls: 'risk-suspeito' },
  'sem-registro': { label: 'Ainda não abriu o app', icon: CircleHelpIcon, cls: '' },
} as const;

function describe(p: VaultPolicy | null): string {
  if (!p || (!p.exigirCofre && !p.bloqueioMaxMin))
    return 'Sem exigências: cada pessoa decide se usa o cofre.';
  const parts = [];
  if (p.exigirCofre) parts.push('cofre obrigatório em todo navegador');
  if (p.bloqueioMaxMin) parts.push(`bloqueio automático em no máximo ${p.bloqueioMaxMin} minutos`);
  return `${parts.join(' e ')[0]!.toUpperCase()}${parts.join(' e ').slice(1)}.`;
}

function PolicyForm({ policy }: { policy: VaultPolicy | null }) {
  const setPolicy = useCompanyStore((s) => s.setPolicy);
  const [exigir, setExigir] = useState(policy?.exigirCofre ?? false);
  const [max, setMax] = useState<number | null>(policy?.bloqueioMaxMin ?? null);
  const [busy, setBusy] = useState(false);
  const changed = exigir !== (policy?.exigirCofre ?? false) || max !== (policy?.bloqueioMaxMin ?? null);
  return (
    <form
      className="space-y-3 rounded-md border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void setPolicy({ exigirCofre: exigir, bloqueioMaxMin: max })
          .then(() =>
            toast.success('Política salva', { description: 'Vale no próximo acesso de cada pessoa.' }),
          )
          .catch((err: unknown) => toast.error(err instanceof Error ? err.message : String(err)))
          .finally(() => setBusy(false));
      }}
    >
      <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={exigir} onCheckedChange={(v) => setExigir(v === true)} className="mt-0.5" />
        <span>
          <span className="font-medium">Exigir o cofre em todo navegador</span>
          <span className="text-muted-foreground block text-xs">
            Quem ainda não tem cofre precisa criar a senha antes de continuar usando o app.
          </span>
        </span>
      </label>
      <div className="space-y-1.5">
        <Label htmlFor="politica-bloqueio">Bloqueio automático</Label>
        <Select
          value={max === null ? 'livre' : String(max)}
          onValueChange={(v) => setMax(v === 'livre' ? null : Number(v))}
        >
          <SelectTrigger id="politica-bloqueio" className="w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="livre">Cada pessoa escolhe</SelectItem>
            {MAX_OPTIONS.map((m) => (
              <SelectItem key={m} value={String(m)}>
                No máximo {m} minutos sem uso
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button type="submit" size="sm" disabled={busy || !changed}>
        {busy && <Loader2Icon className="animate-spin" />} Salvar política
      </Button>
    </form>
  );
}

function ComplianceReport() {
  const [rows, setRows] = useState<ComplianceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setRows((await authApi.vaultCompliance()).pessoas);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  const policy = useCompanyStore((s) => s.policy);
  useEffect(() => {
    void load();
  }, [policy, load]);

  if (error) return <p className="text-destructive text-sm">{error}</p>;
  if (!rows) return <p className="text-muted-foreground text-sm">Carregando…</p>;
  const ok = rows.filter((r) => r.situacao === 'cumpre').length;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm">
          <strong>{ok}</strong> de {rows.length} pessoa(s) cumprem a política.
        </p>
        <Button size="sm" variant="ghost" onClick={() => void load()}>
          <RefreshCwIcon /> Atualizar
        </Button>
      </div>
      <ul className="divide-y rounded-md border" aria-label="Quem cumpre a política">
        {rows.map((r) => {
          const s = SITUACAO[r.situacao];
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{r.nome}</span>{' '}
                <span className="text-muted-foreground text-xs">@{r.usuario}</span>
                {r.navegadores.length > 0 && (
                  <span className="text-muted-foreground block text-xs">
                    {r.navegadores
                      .filter((n) => !n.antigo)
                      .slice(0, 3)
                      .map(
                        (n) =>
                          `${n.navegador || 'Navegador'}: ${n.cofre ? 'cofre ligado' : 'sem cofre'}, bloqueio ${
                            n.bloqueioMin ? `${n.bloqueioMin} min` : 'nunca'
                          } (${formatShortDateTime(new Date(n.informadoEm))})`,
                      )
                      .join(' · ')}
                    {r.navegadores.filter((n) => !n.antigo).length > 3 &&
                      ` · e mais ${r.navegadores.filter((n) => !n.antigo).length - 3}`}
                    {r.navegadores.some((n) => n.antigo) &&
                      ` · ${r.navegadores.filter((n) => n.antigo).length} sem uso nesta semana (não conta)`}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
                  s.cls && `${s.cls} border-(--c)/40 bg-(--cs)`,
                )}
              >
                <s.icon className={cn('size-3.5', s.cls && 'text-(--ci)')} aria-hidden /> {s.label}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-muted-foreground text-xs">
        Cada navegador informa só se o cofre está ligado e o tempo de bloqueio. Contam os navegadores usados
        na última semana; os que não aparecem há 30 dias saem do relatório.
      </p>
    </div>
  );
}

export function VaultPolicyPanel() {
  const policy = useCompanyStore((s) => s.policy);
  const compliant = useCompanyStore((s) => s.compliant);
  const canEdit = useCan('empresa.configurar');
  const canSee = useCan('equipe.ver');
  return (
    <div className="space-y-3">
      <p className="text-sm">{describe(policy)}</p>
      {compliant === false && (
        <p
          role="alert"
          className="risk-suspeito rounded-md border border-(--c)/40 bg-(--cs) px-3 py-2 text-sm"
        >
          Este navegador ainda não cumpre a política da empresa.
        </p>
      )}
      {canEdit && <PolicyForm key={`${policy?.atualizadoEm ?? 0}`} policy={policy} />}
      {canSee && <ComplianceReport />}
    </div>
  );
}
