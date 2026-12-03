import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  HomeIcon,
  Loader2Icon,
  PaperclipIcon,
  PenLineIcon,
  SendIcon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react';
import { registrableDomain, RISK_LEVELS } from '@/core';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatBytes } from '@/lib/format';
import { MAIL_LIMITS } from '@/shared/mail-limits';
import { defaultInsertPoint, fileToAttachment, type ComposeMode } from '@/services/mail/compose';
import { useAccountsStore } from '@/state/accounts-store';
import { capableOf, useIntegrationsStore } from '@/state/integrations-store';
import { useFoldersStore } from '@/state/folders-store';
import { sendWarnings, type SendWarning } from '@/services/mail/send-checks';
import { DomainCompare } from '@/features/reader/email-reader';
import { formatShortDateTime } from '@/lib/format';
import { draftConversationKey } from '@/services/team/conversation';
import { useAuthStore } from '@/state/auth-store';
import { useTeamStore } from '@/state/team-store';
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

/** Domínios que a pessoa conhece: as próprias contas e quem escreveu sem alerta na pasta aberta. */
function knownDomains(accountEmails: readonly string[]): string[] {
  const out = new Set<string>();
  for (const email of accountEmails) {
    const d = email.split('@')[1];
    if (d) out.add(registrableDomain(d));
  }
  for (const e of useFoldersStore.getState().emails) {
    if ((e.analysis.level === 'ok' || e.analysis.level === 'atencao') && e.parsed.from.domain) {
      out.add(registrableDomain(e.parsed.from.domain));
    }
  }
  return [...out];
}

const TITLES: Record<ComposeMode, string> = {
  new: 'Nova mensagem',
  reply: 'Responder',
  replyAll: 'Responder a todos',
  forward: 'Encaminhar',
};

function Row({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
      <Label htmlFor={id} className="text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

export function ComposeDialog() {
  const draft = useAccountsStore((s) => s.composer);
  const accounts = useAccountsStore((s) => s.accounts);
  const sending = useAccountsStore((s) => s.sending);
  const { updateComposer, closeComposer, send } = useAccountsStore();
  const [showCopies, setShowCopies] = useState(false);
  /** Avisos antes de enviar (SEG-04); null = nada a confirmar. */
  const [warnings, setWarnings] = useState<SendWarning[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  /** A pessoa já clicou/digitou na mensagem? Se não, o imóvel entra antes do texto citado. */
  const cursorMoved = useRef(false);
  const hasPropertySources = useIntegrationsStore((s) => capableOf(s.integrations, 'properties').length > 0);
  const openPropertySearch = useIntegrationsStore((s) => s.openPropertySearch);

  // PRD-02: resposta numa caixa da equipe. Avisa que estou respondendo (renova enquanto a janela
  // estiver aberta) e mostra se outra pessoa está respondendo ou já respondeu.
  const caixa = accounts.find((a) => a.id === draft?.accountId)?.sharedId ?? null;
  const chave = draft && caixa ? draftConversationKey(draft) : null;
  // Marcado quando a resposta na caixa da equipe começa (efeito abaixo).
  const openedAt = useRef(0);
  const teamState = useTeamStore((s) => (caixa && chave ? (s.conversations[caixa]?.[chave] ?? null) : null));
  const me = useAuthStore((s) => s.user?.id);
  useEffect(() => {
    if (!caixa || !chave) return;
    openedAt.current = Date.now();
    return useTeamStore.getState().startReplying(caixa, chave);
  }, [caixa, chave]);
  const repliedMeanwhile =
    teamState?.ultimaResposta && teamState.ultimaResposta.por?.id !== me ? teamState.ultimaResposta : null;

  if (!draft) return null;
  const totalSize = draft.attachments.reduce((n, a) => n + a.size, 0);
  const risky = draft.originalLevel === 'golpe' || draft.originalLevel === 'suspeito';
  const copiesVisible = showCopies || !!draft.cc || !!draft.bcc;

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const added = await Promise.all(Array.from(files).map(fileToAttachment));
    const next = [...draft.attachments, ...added];
    const size = next.reduce((n, a) => n + a.size, 0);
    if (size > MAIL_LIMITS.maxAttachmentsTotalBytes) {
      toast.error('Anexos grandes demais', {
        description: `O limite é ${formatBytes(MAIL_LIMITS.maxAttachmentsTotalBytes)} no total. Para arquivos maiores, envie um link (Google Drive, OneDrive…).`,
      });
      return;
    }
    updateComposer({ attachments: next });
  };

  const trySend = async () => {
    if (sending) return;
    const found = sendWarnings({
      body: draft.body,
      attachmentCount: draft.attachments.length,
      to: draft.to,
      cc: draft.cc,
      bcc: draft.bcc,
      knownDomains: knownDomains(accounts.map((a) => a.email)),
    });
    if (caixa && chave) {
      const conflict = await useTeamStore.getState().replyConflict(caixa, chave, openedAt.current);
      if (conflict)
        found.unshift({
          id: 'resposta-duplicada',
          message: `${conflict.por} já respondeu esta conversa (${formatShortDateTime(new Date(conflict.em))}), depois que você abriu esta resposta. Confira para o cliente não receber duas respostas.`,
        });
    }
    if (found.length) setWarnings(found);
    else void send();
  };

  const requestClose = () => {
    if (sending) return;
    const dirty = draft.body.trim() || draft.subject.trim() || draft.to.trim() || draft.attachments.length;
    if (!dirty || window.confirm('Descartar esta mensagem?')) closeComposer();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && requestClose()}>
      <DialogContent
        className="flex max-h-[94vh] flex-col gap-3 sm:max-w-2xl"
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          requestClose();
        }}
      >
        <DialogHeader>
          <DialogTitle>{TITLES[draft.mode]}</DialogTitle>
          <DialogDescription className="sr-only">Escreva e envie um e-mail</DialogDescription>
        </DialogHeader>

        {risky && (
          <div
            role="alert"
            className="risk-golpe flex gap-2 rounded-lg border border-(--c)/50 bg-(--cs) p-3 text-sm"
          >
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-(--ci)" />
            <span>
              A mensagem original foi classificada como{' '}
              <strong>{RISK_LEVELS[draft.originalLevel!].label.toLowerCase()}</strong>. Não envie senhas,
              documentos ou dados bancários. Na dúvida, contate a empresa pelo telefone ou site oficial.
            </span>
          </div>
        )}

        {(teamState?.respondendo || repliedMeanwhile) && (
          <div
            role="status"
            data-testid="reply-presence"
            className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-950 dark:text-amber-100"
          >
            <PenLineIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {teamState?.respondendo && (
                <>
                  <strong>{teamState.respondendo.nome}</strong> também está com esta conversa aberta para
                  responder.{' '}
                </>
              )}
              {repliedMeanwhile && (
                <>
                  <strong>{repliedMeanwhile.por?.nome ?? 'Alguém da equipe'}</strong> respondeu{' '}
                  {formatShortDateTime(new Date(repliedMeanwhile.em))}.{' '}
                </>
              )}
              Combine pelas notas da conversa antes de enviar.
            </span>
          </div>
        )}

        <form
          className="flex min-h-0 flex-1 flex-col gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            void trySend();
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              void trySend();
            }
          }}
        >
          {accounts.length > 1 && (
            <Row id="compose-from" label="De">
              <Select
                value={draft.accountId ?? undefined}
                onValueChange={(v) => updateComposer({ accountId: v })}
              >
                <SelectTrigger id="compose-from">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.displayName ? `${a.displayName} <${a.email}>` : a.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Row>
          )}
          <Row id="compose-to" label="Para">
            <div className="flex gap-2">
              <Input
                id="compose-to"
                value={draft.to}
                onChange={(e) => updateComposer({ to: e.target.value })}
                placeholder="cliente@exemplo.com, outro@exemplo.com"
                autoFocus={draft.mode === 'new' || draft.mode === 'forward'}
              />
              {!copiesVisible && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowCopies(true)}>
                  Cc/Cco
                </Button>
              )}
            </div>
          </Row>
          {copiesVisible && (
            <>
              <Row id="compose-cc" label="Cc">
                <Input
                  id="compose-cc"
                  value={draft.cc}
                  onChange={(e) => updateComposer({ cc: e.target.value })}
                />
              </Row>
              <Row id="compose-bcc" label="Cco">
                <Input
                  id="compose-bcc"
                  value={draft.bcc}
                  onChange={(e) => updateComposer({ bcc: e.target.value })}
                  placeholder="Cópia oculta"
                />
              </Row>
            </>
          )}
          <Row id="compose-subject" label="Assunto">
            <Input
              id="compose-subject"
              value={draft.subject}
              onChange={(e) => updateComposer({ subject: e.target.value })}
            />
          </Row>
          <Textarea
            ref={bodyRef}
            onKeyUp={() => (cursorMoved.current = true)}
            onMouseUp={() => (cursorMoved.current = true)}
            aria-label="Mensagem"
            value={draft.body}
            onChange={(e) => updateComposer({ body: e.target.value })}
            className="[field-sizing:fixed] min-h-60 flex-1 resize-none font-sans"
            autoFocus={draft.mode === 'reply' || draft.mode === 'replyAll'}
            onFocus={(e) => {
              if (draft.mode === 'reply' || draft.mode === 'replyAll')
                e.currentTarget.setSelectionRange(0, 0);
            }}
          />

          {draft.attachments.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Anexos">
              {draft.attachments.map((a) => (
                <li
                  key={a.id}
                  className="bg-muted/40 flex items-center gap-1.5 rounded-md border py-1 pr-1 pl-2 text-xs"
                >
                  <PaperclipIcon className="size-3" />
                  <span className="max-w-48 truncate">{a.name}</span>
                  <span className="text-muted-foreground">{formatBytes(a.size)}</span>
                  <button
                    type="button"
                    className="text-muted-foreground hover:bg-background hover:text-foreground rounded p-0.5"
                    aria-label={`Remover ${a.name}`}
                    onClick={() =>
                      updateComposer({ attachments: draft.attachments.filter((x) => x.id !== a.id) })
                    }
                  >
                    <XIcon className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <DialogFooter className="items-center gap-2 sm:justify-between">
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <PaperclipIcon /> Anexar
              </Button>
              {hasPropertySources && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    openPropertySearch({
                      kind: 'insert',
                      cursor: cursorMoved.current
                        ? (bodyRef.current?.selectionStart ?? null)
                        : defaultInsertPoint(draft.body),
                    })
                  }
                >
                  <HomeIcon /> Inserir imóvel
                </Button>
              )}
              <span className="text-muted-foreground text-xs">
                {totalSize
                  ? `${formatBytes(totalSize)} de ${formatBytes(MAIL_LIMITS.maxAttachmentsTotalBytes)}`
                  : 'Ctrl+Enter envia'}
              </span>
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  void addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={requestClose} disabled={sending}>
                Descartar
              </Button>
              <Button type="submit" disabled={sending || !draft.accountId}>
                {sending ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
                {sending ? 'Enviando…' : 'Enviar'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
      <AlertDialog open={!!warnings} onOpenChange={(o) => !o && setWarnings(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <TriangleAlertIcon className="size-5" /> Revise antes de enviar
            </AlertDialogTitle>
            <AlertDialogDescription>
              {warnings?.length === 1 ? 'Encontramos um ponto' : 'Encontramos alguns pontos'} que costumam
              virar erro de envio.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="space-y-2 text-sm">
            {warnings?.map((w, i) => (
              <li
                key={i}
                className={`${w.highlight ? 'risk-golpe' : 'risk-suspeito'} rounded-md border border-(--c)/40 bg-(--cs) px-3 py-2`}
              >
                {w.message}
                {w.highlight && <DomainCompare highlight={w.highlight} />}
              </li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus>Voltar e corrigir</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setWarnings(null);
                void send();
              }}
            >
              Enviar mesmo assim
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
