/**
 * Quem é o remetente (SEG-05) e quanto confiar nele (SEG-06): "primeira vez", histórico com datas e
 * assuntos, nota de 0 a 100 explicada e selo verde para remetentes conhecidos.
 */
import { useState } from 'react';
import { ChevronDownIcon, ShieldCheckIcon, UserRoundIcon, UserRoundSearchIcon } from 'lucide-react';
import { RISK_LEVELS, stripSubjectPrefixes, TRUST_LABELS, type TrustScore } from '@/core';
import { Card, CardContent } from '@/components/ui/card';
import { riskClass } from '@/features/risk/risk-meta';
import { formatShortDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { InspectedEmail } from '@/services/inspection';
import { senderHeadline, useSenderTrust } from './sender-trust-data';

/** Selinho para a lista de mensagens: verde (selo) ou âmbar (primeira vez). */
export function SenderChip({ email }: { email: InspectedEmail }) {
  const st = useSenderTrust(email);
  if (!st) return null;
  if (st.trust.seal)
    return (
      <span
        className="risk-ok inline-flex items-center gap-0.5 text-xs font-medium text-(--ci)"
        title={`Selo verde: remetente conhecido, autenticado (nota ${st.trust.score})`}
      >
        <ShieldCheckIcon className="size-3" aria-hidden /> Conhecido
      </span>
    );
  if (st.history.firstTime)
    return (
      <span
        className="risk-atencao inline-flex items-center gap-0.5 rounded-sm bg-(--cs) px-1 text-xs font-medium text-(--ci)"
        title="Primeira vez que este endereço escreve (neste navegador)"
      >
        <UserRoundSearchIcon className="size-3" aria-hidden /> 1ª vez
      </span>
    );
  return null;
}

const LABEL_CLASS: Record<TrustScore['label'], string> = {
  confiavel: 'risk-ok',
  provavel: 'risk-ok',
  desconhecido: 'risk-atencao',
  desconfie: 'risk-suspeito',
};

export function SenderTrustCard({ email }: { email: InspectedEmail }) {
  const st = useSenderTrust(email);
  const [open, setOpen] = useState(false);
  if (!st) return null;
  const { history, trust } = st;
  const Icon = trust.seal ? ShieldCheckIcon : history.firstTime ? UserRoundSearchIcon : UserRoundIcon;
  const tone = trust.seal ? 'risk-ok' : history.firstTime ? 'risk-atencao' : LABEL_CLASS[trust.label];

  return (
    <Card className="gap-3 py-4" aria-label="Remetente">
      <CardContent className="space-y-3 px-4">
        <div className={cn(tone, 'flex flex-col gap-3 sm:flex-row sm:items-center')}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-(--cs)">
            <Icon className="size-5 text-(--ci)" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {senderHeadline(st)}
              {trust.seal && (
                <span className="ml-2 rounded-sm bg-(--cs) px-1.5 py-0.5 text-xs font-semibold text-(--ci)">
                  Selo verde
                </span>
              )}
            </p>
            <p className="text-muted-foreground text-sm">
              {trust.seal
                ? 'Autenticado (SPF e DKIM) e com histórico neste navegador. Mesmo assim, confirme pedidos de pagamento por telefone.'
                : history.firstTime
                  ? 'Nenhum e-mail anterior deste endereço neste navegador e você nunca escreveu para ele. Desconfie de pedidos de pagamento, dados ou senha.'
                  : 'Histórico calculado com os e-mails guardados neste navegador.'}
            </p>
          </div>
          <div className={cn(LABEL_CLASS[trust.label], 'w-full shrink-0 sm:w-40')}>
            <p className="text-muted-foreground text-xs">Confiança no remetente</p>
            <p className="text-lg font-semibold tabular-nums">
              {trust.score}
              <span className="text-muted-foreground text-sm font-normal"> / 100</span>{' '}
              <span className="text-sm font-medium text-(--ci)">{TRUST_LABELS[trust.label]}</span>
            </p>
            <div
              className="bg-foreground/10 mt-1 h-1.5 overflow-hidden rounded-full"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={trust.score}
              aria-label="Confiança no remetente"
            >
              <div className="h-full rounded-full bg-(--c)" style={{ width: `${trust.score}%` }} />
            </div>
          </div>
        </div>

        <button
          type="button"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <ChevronDownIcon className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden />
          {open ? 'Esconder' : 'Ver'} por quê{history.recent.length ? ' e o histórico' : ''}
        </button>

        {open && (
          <div className="grid gap-4 md:grid-cols-2">
            <section>
              <h4 className="text-muted-foreground mb-1.5 text-xs font-medium tracking-wide uppercase">
                Como a nota foi calculada
              </h4>
              <ul className="space-y-1 text-sm">
                <li className="text-muted-foreground flex justify-between gap-3">
                  <span>Ponto de partida</span>
                  <span className="font-mono tabular-nums">50</span>
                </li>
                {trust.factors.map((f, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span>{f.text}</span>
                    <span
                      className={cn(
                        'shrink-0 font-mono tabular-nums',
                        f.delta >= 0 ? 'risk-ok text-(--ci)' : 'risk-golpe text-(--ci)',
                      )}
                    >
                      {f.delta >= 0 ? '+' : '−'}
                      {Math.abs(f.delta)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h4 className="text-muted-foreground mb-1.5 text-xs font-medium tracking-wide uppercase">
                E-mails anteriores de <span className="normal-case">{history.address}</span>
              </h4>
              {history.recent.length ? (
                <ol className="space-y-1 text-sm">
                  {history.recent.map((m, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <span
                        className={cn(riskClass(m.level), 'size-2 shrink-0 rounded-full bg-(--c)')}
                        role="img"
                        aria-label={RISK_LEVELS[m.level].label}
                      />
                      <span className="text-muted-foreground w-24 shrink-0 text-xs tabular-nums">
                        {m.date ? formatShortDateTime(new Date(m.date)) : 'sem data'}
                      </span>
                      <span className="min-w-0 truncate">{stripSubjectPrefixes(m.subject) || m.subject}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-muted-foreground text-sm">Nenhum e-mail anterior neste navegador.</p>
              )}
              {history.wroteTo > 0 && (
                <p className="text-muted-foreground mt-2 text-xs">
                  Você escreveu para este endereço{' '}
                  {history.wroteTo === 1 ? '1 vez' : `${history.wroteTo} vezes`} (pasta Enviados).
                </p>
              )}
            </section>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
