import { useState } from 'react';
import { ArrowLeftIcon, CopyIcon, LanguagesIcon, Trash2Icon } from 'lucide-react';
import { RISK_LEVELS, formatAddress, stripSubjectPrefixes, type Signal, type SignalTone } from '@/core';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { CrmContactCard } from '@/features/integrations/crm-contact-card';
import { RISK_ICON, riskClass } from '@/features/risk/risk-meta';
import { copyToClipboard } from '@/lib/clipboard';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { InspectedEmail } from '@/services/inspection';
import type { Folder } from '@/storage';
import { ReaderTabs } from './reader-tabs';
import { RemoteActions } from './remote-actions';
import { SenderTrustCard } from './sender-trust';

const TONE_STYLE: Record<SignalTone, { className: string; dot: string; label: string }> = {
  danger: { className: 'risk-golpe bg-(--cs)', dot: 'bg-(--c)', label: 'Alerta forte' },
  warning: { className: 'risk-suspeito bg-(--cs)', dot: 'bg-(--c)', label: 'Alerta' },
  positive: { className: 'risk-ok bg-(--cs)', dot: 'bg-(--c)', label: 'Ponto positivo' },
  neutral: { className: 'bg-muted/60', dot: 'bg-muted-foreground/50', label: 'Informação' },
};

/** Domínio falso × verdadeiro, com a letra trocada destacada (SEG-02). */
export function DomainCompare({ highlight }: { highlight: NonNullable<Signal['highlight']> }) {
  return (
    <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono text-[0.8125rem]">
      <dt className="text-muted-foreground font-sans text-xs leading-5">Neste e-mail</dt>
      <dd className="break-all" aria-label={`Domínio do e-mail: ${highlight.shown}`}>
        {highlight.parts.map((p, i) =>
          p.changed ? (
            <mark
              key={i}
              className="rounded-sm bg-(--c) px-0.5 font-semibold text-white"
              title={p.real ? `No verdadeiro: «${p.real}»` : 'Não existe no verdadeiro'}
            >
              {p.shown || '␣'}
            </mark>
          ) : (
            <span key={i}>{p.shown}</span>
          ),
        )}
      </dd>
      <dt className="text-muted-foreground font-sans text-xs leading-5">Verdadeiro</dt>
      <dd className="break-all" aria-label={`Domínio verdadeiro: ${highlight.real}`}>
        {highlight.parts.map((p, i) =>
          p.changed ? (
            <span key={i} className="font-semibold underline decoration-2 underline-offset-2">
              {p.real || '␣'}
            </span>
          ) : (
            <span key={i}>{p.real}</span>
          ),
        )}
      </dd>
    </dl>
  );
}

function SignalItem({ signal }: { signal: Signal }) {
  const tone = TONE_STYLE[signal.tone];
  return (
    <li className={cn('flex items-start gap-3 rounded-md px-3 py-2 text-sm', tone.className)}>
      <span
        className={cn('mt-1.5 size-2 shrink-0 rounded-full', tone.dot)}
        aria-label={tone.label}
        role="img"
      />
      <div className="min-w-0 flex-1">
        <span>{signal.message}</span>
        {signal.highlight && <DomainCompare highlight={signal.highlight} />}
      </div>
      {signal.points > 0 && (
        <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
          +{signal.points}
        </span>
      )}
    </li>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

interface Props {
  email: InspectedEmail;
  /** Pasta de origem — se for de uma conta, mostra as ações do servidor. */
  folder?: Folder | null;
  onBack?: () => void;
  onRemove(id: string): void;
}

export function EmailReader({ email, folder, onBack, onRemove }: Props) {
  const remote = !!folder?.source && !!email.meta.remote;
  const [confirmRemove, setConfirmRemove] = useState(false);
  const { parsed: p, analysis: a, meta } = email;
  const info = RISK_LEVELS[a.level];
  const Icon = RISK_ICON[a.level];
  const d = p.fromDomain;

  return (
    <article className="space-y-4" aria-label={`E-mail: ${p.subject}`}>
      {onBack && (
        <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 lg:hidden">
          <ArrowLeftIcon /> Voltar à lista
        </Button>
      )}

      <section
        className={cn(riskClass(a.level), 'rounded-xl border-2 border-(--c) bg-(--cs) p-4 sm:p-5')}
        aria-label="Classificação"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Icon className="size-10 shrink-0 text-(--ci)" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-(--ci)">{info.label}</h2>
            <p className="text-sm">{info.advice}</p>
          </div>
          <div className="w-full shrink-0 sm:w-44">
            <p className="text-muted-foreground text-xs">Pontuação de risco</p>
            <p className="text-2xl font-semibold tabular-nums">
              {a.score}
              <span className="text-muted-foreground text-sm font-normal"> / 100</span>
            </p>
            <div
              className="bg-foreground/10 mt-1 h-2 overflow-hidden rounded-full"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={a.score}
              aria-label="Pontuação de risco"
            >
              <div className="h-full rounded-full bg-(--c)" style={{ width: `${a.score}%` }} />
            </div>
          </div>
        </div>
      </section>

      <SenderTrustCard email={email} />

      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <h3 className="text-muted-foreground mb-2 text-sm font-medium">Por que esta classificação?</h3>
          <ul className="space-y-1.5">
            {a.signals.map((s, i) => (
              <SignalItem key={`${s.ruleId}-${i}`} signal={s} />
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <CardContent className="space-y-3 px-4">
          <h1 className="text-xl font-semibold break-words">
            {stripSubjectPrefixes(p.subject) || p.subject}
          </h1>
          <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1.5 text-sm">
            <Meta label="De">
              <strong className="font-medium">{formatAddress(p.from) || '(sem remetente)'}</strong>
            </Meta>
            <Meta label="Para">{p.to.length ? p.to.map(formatAddress).join(', ') : '(não informado)'}</Meta>
            {p.cc.length > 0 && <Meta label="Cópia">{p.cc.map(formatAddress).join(', ')}</Meta>}
            <Meta label="Data">
              {formatDateTime(p.date)} <span className="text-muted-foreground">(Brasília)</span>
              {p.dateSource === 'filename' && (
                <span className="text-muted-foreground block text-xs">deduzida do nome do arquivo</span>
              )}
            </Meta>
            <Meta label="Arquivo">
              <span className="flex items-start gap-1">
                <code className="font-mono text-xs break-all">{meta.fileName}</code>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="-my-1.5 shrink-0"
                  aria-label="Copiar nome do arquivo"
                  onClick={() => copyToClipboard(meta.fileName, 'Nome do arquivo copiado')}
                >
                  <CopyIcon />
                </Button>
              </span>
            </Meta>
          </dl>
          {remote ? (
            <div className="border-t pt-3">
              <RemoteActions email={email} folder={folder!} />
              {email.meta.remote?.trimmed && (
                <p className="text-muted-foreground mt-2 text-xs">
                  Mensagem grande: os anexos foram listados, mas o conteúdo deles não foi baixado.
                </p>
              )}
            </div>
          ) : (
            <div className="flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                onClick={() => setConfirmRemove(true)}
              >
                <Trash2Icon /> Remover da pasta
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <CrmContactCard email={email} folder={folder} />

      {d.isIdn && (
        <section className="risk-suspeito rounded-xl border border-dashed border-(--c) bg-(--cs) p-4 text-sm">
          <h3 className="mb-2 flex items-center gap-2 font-medium">
            <LanguagesIcon className="size-4" /> Domínio traduzido
          </h3>
          <p className="flex flex-wrap items-center gap-2">
            <code className="bg-background rounded px-1.5 py-0.5 font-mono text-xs">{d.ascii}</code>
            <span aria-hidden>→</span>
            <strong className="text-base">{d.unicode}</strong>
          </p>
          <p className="text-muted-foreground mt-2">
            {d.isNonLatin || d.isMixedScript ? `Usa alfabeto ${d.scripts.join(', ')}. ` : ''}
            Domínios com acento ou em outros alfabetos (como o cirílico) são gravados num código chamado{' '}
            <em>punycode</em> (começa com “xn--”). Webmails antigos não convertem isso de volta e podem exibir
            erro na caixa de entrada.
          </p>
        </section>
      )}

      <ReaderTabs key={email.id} email={email} />

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover este e-mail da pasta?</AlertDialogTitle>
            <AlertDialogDescription>
              O arquivo original não é afetado. Você pode adicioná-lo de novo depois.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => onRemove(email.id)}>Remover</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
