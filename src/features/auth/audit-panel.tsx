/**
 * Trilha de auditoria (PLT-07): quem entrou, abriu, enviou e mudou o quê. Só metadados — o
 * servidor nunca grava assunto, texto, endereços nem anexos. Consultar também fica registrado.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DownloadIcon, Loader2Icon, RefreshCwIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { authApi, AuthApiError, type AuditEntry } from '@/services/auth/auth-api';
import { csvCell, downloadText } from '@/services/export';
import { AUDIT_CATEGORIES, categoryOf, describeAction, type AuditCategory } from './audit-labels';

const fmt = (t: number) =>
  new Date(t).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'medium',
  });

const ALERT = new Set(['login.falhou', 'login.segundo_fator_falhou', 'acesso.negado']);

export function AuditPanel() {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState<AuditCategory>('todos');
  const [person, setPerson] = useState('todas');

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setRows(await authApi.audit({ limite: 500 }));
    } catch (e) {
      toast.error(e instanceof AuthApiError ? e.message : 'Não foi possível carregar a trilha.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const people = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows ?? []) if (r.pessoaId && r.pessoa) map.set(r.pessoaId, r.pessoa);
    return [...map].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  }, [rows]);

  const visible = useMemo(
    () =>
      (rows ?? []).filter(
        (r) =>
          (category === 'todos' || categoryOf(r.acao) === category) &&
          (person === 'todas' || r.pessoaId === person),
      ),
    [rows, category, person],
  );

  const exportCsv = () => {
    const header = ['Quando (Brasília)', 'Pessoa', 'O quê', 'Código da ação', 'IP'];
    const lines = visible.map((r) =>
      [fmt(r.quando), r.pessoa ?? '—', describeAction(r), r.acao, r.ip ?? ''].map(csvCell).join(';'),
    );
    const stamp = new Date().toISOString().slice(0, 10);
    downloadText(
      `\uFEFF${[header.map(csvCell).join(';'), ...lines].join('\r\n')}`,
      `trilha-de-auditoria-${stamp}.csv`,
      'text/csv;charset=utf-8',
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="trilha-tipo">Tipo</Label>
          <Select value={category} onValueChange={(v) => setCategory(v as AuditCategory)}>
            <SelectTrigger id="trilha-tipo" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AUDIT_CATEGORIES.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="trilha-pessoa">Pessoa</Label>
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger id="trilha-pessoa" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              {people.map(([id, nome]) => (
                <SelectItem key={id} value={id}>
                  {nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={busy}>
            {busy ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} Atualizar
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!visible.length}>
            <DownloadIcon /> Planilha (CSV)
          </Button>
        </div>
      </div>

      {!rows ? (
        <Loader2Icon className="text-muted-foreground animate-spin" />
      ) : !visible.length ? (
        <p className="text-muted-foreground rounded-md border border-dashed p-4 text-sm">
          Nada com esse filtro.
        </p>
      ) : (
        <ol className="divide-y rounded-md border" aria-label="Registros da trilha de auditoria">
          {visible.map((r) => (
            <li
              key={r.id}
              className={cn(
                'grid gap-x-3 px-3 py-2 text-sm sm:grid-cols-[9.5rem_10rem_1fr]',
                ALERT.has(r.acao) && 'risk-suspeito bg-(--cs)',
              )}
            >
              <span className="text-muted-foreground font-mono text-xs sm:pt-0.5">{fmt(r.quando)}</span>
              <span className="truncate font-medium">{r.pessoa ?? '—'}</span>
              <span>{describeAction(r)}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="text-muted-foreground text-xs">
        Mostra os 500 registros mais recentes. A trilha não pode ser apagada nem alterada pelo app; quem a
        consulta também fica registrado.
      </p>
    </div>
  );
}
