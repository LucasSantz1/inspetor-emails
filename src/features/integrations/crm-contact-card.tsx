import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  BuildingIcon,
  ExternalLinkIcon,
  HomeIcon,
  Loader2Icon,
  MailIcon,
  PhoneIcon,
  PlugIcon,
  RefreshCwIcon,
  UserPlusIcon,
  UserRoundIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { copyToClipboard } from '@/lib/clipboard';
import { safeExternalUrl } from '@/lib/safe-url';
import { draftFrom } from '@/services/mail/compose';
import type { InspectedEmail } from '@/services/inspection';
import { useAccountsStore } from '@/state/accounts-store';
import { canSendLead, capableOf, useIntegrationsStore, type ContactLookup } from '@/state/integrations-store';
import type { Folder } from '@/storage';

/**
 * Resultados por endereço durante a sessão: trocar de e-mail e voltar não consulta o CRM
 * de novo (protege limites como os 20 pedidos/minuto do ImobiBrasil).
 */
const lookupCache = new Map<string, Promise<ContactLookup>>();

function useSenderLookup(address: string, sourcesKey: string, version: number) {
  const enabled = !!sourcesKey;
  const searchContacts = useIntegrationsStore((s) => s.searchContacts);
  const [state, setState] = useState<{ key: string; data: ContactLookup | null; loading: boolean }>({
    key: '',
    data: null,
    loading: false,
  });
  const key = `${sourcesKey}|${version}|${address.toLowerCase()}`;
  useEffect(() => {
    if (!enabled || !address) return;
    let alive = true;
    // Espera um pouco: quem passa rápido pelas mensagens não dispara buscas à toa.
    const timer = setTimeout(() => {
      let pending = lookupCache.get(key);
      if (!pending) {
        pending = searchContacts(address);
        lookupCache.set(key, pending);
        pending.then((r) => r.errors.length && lookupCache.delete(key)).catch(() => lookupCache.delete(key));
      }
      setState({ key, data: null, loading: true });
      void pending.then((data) => alive && setState({ key, data, loading: false }));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, address, enabled, searchContacts]);
  return state.key === key ? state : { key, data: null, loading: enabled && !!address };
}

interface Props {
  email: InspectedEmail;
  folder?: Folder | null;
}

/** Cartão “CRM” no leitor: quem é o remetente no CRM e atalho para responder com um imóvel. */
export function CrmContactCard({ email, folder }: Props) {
  const { integrations, loaded, openDialog, openPropertySearch, sendLead } = useIntegrationsStore();
  const account = useAccountsStore((s) => s.accounts.find((a) => a.id === folder?.source?.accountId));
  const firstAccount = useAccountsStore((s) => s.accounts[0]);
  const openComposer = useAccountsStore((s) => s.openComposer);
  const [version, setVersion] = useState(0);
  const [sendingLead, setSendingLead] = useState(false);

  const sender = email.parsed.replyTo[0]?.address || email.parsed.from.address;
  const contactSources = capableOf(integrations, 'contacts');
  const propertySources = capableOf(integrations, 'properties');
  const leadTarget = integrations.find(canSendLead);
  const sourcesKey = contactSources.map((i) => `${i.id}@${i.updatedAt}`).join(',');
  const { data, loading } = useSenderLookup(sender, sourcesKey, version);

  if (!loaded) return null;

  if (!integrations.length) {
    return (
      <div className="text-muted-foreground flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-xs">
        <PlugIcon className="size-3.5" aria-hidden />
        <span className="flex-1">
          Conecte o CRM para ver quem é o cliente e responder com imóveis sem sair do e-mail.
        </span>
        <Button size="sm" variant="ghost" className="h-7" onClick={() => openDialog()}>
          Conectar CRM
        </Button>
      </div>
    );
  }

  const replyAccount = account ?? firstAccount;
  const respondWithProperty = () =>
    openPropertySearch(
      replyAccount
        ? {
            kind: 'reply',
            label: 'Responder com este',
            onPick: (block) => {
              const draft = draftFrom(email, 'reply', replyAccount.id, replyAccount.email);
              openComposer({ ...draft, body: `${block}\n${draft.body}` });
            },
          }
        : { kind: 'browse' },
    );

  const registerLead = async () => {
    if (!leadTarget) return;
    setSendingLead(true);
    try {
      const message = await sendLead(leadTarget.id, {
        name: email.parsed.from.name || sender.split('@')[0] || sender,
        email: sender,
        message: `Assunto: ${email.parsed.subject}\n\n${email.parsed.text.slice(0, 3000)}`,
      });
      toast.success(message);
    } catch (e) {
      toast.error('Lead não cadastrado', { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setSendingLead(false);
    }
  };

  const matches = data?.matches ?? [];

  return (
    <Card className="gap-3 py-3">
      <CardContent className="space-y-3 px-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-muted-foreground flex flex-1 items-center gap-1.5 text-sm font-medium">
            <UserRoundIcon className="size-4" aria-hidden /> No CRM
          </h3>
          {propertySources.length > 0 && (
            <Button size="sm" variant="outline" onClick={respondWithProperty}>
              <HomeIcon /> {replyAccount ? 'Responder com imóvel' : 'Buscar imóvel'}
            </Button>
          )}
          {contactSources.length > 0 && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Buscar de novo no CRM"
              title="Buscar de novo no CRM"
              onClick={() => setVersion((v) => v + 1)}
              disabled={loading}
            >
              <RefreshCwIcon className={loading ? 'animate-spin' : undefined} />
            </Button>
          )}
        </div>

        {contactSources.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            Os CRMs conectados não têm busca de clientes. Para ver o cliente aqui, conecte um CRM com clientes
            (Vista, HubSpot, Pipedrive, RD Station, Bitrix24 ou API personalizada).
          </p>
        ) : loading ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2Icon className="size-4 animate-spin" /> Procurando {sender}…
          </p>
        ) : matches.length ? (
          <ul className="space-y-2">
            {matches.map(({ integration, contact }) => (
              <li
                key={`${integration.id}:${contact.id}`}
                className="bg-muted/40 rounded-md px-3 py-2 text-sm"
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{contact.name}</p>
                    {contact.company && (
                      <p className="text-muted-foreground flex items-center gap-1 text-xs">
                        <BuildingIcon className="size-3" aria-hidden /> {contact.company}
                      </p>
                    )}
                  </div>
                  <span className="text-muted-foreground shrink-0 text-[11px]">{integration.label}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  {contact.phones.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className="hover:text-foreground text-muted-foreground flex items-center gap-1"
                      onClick={() => copyToClipboard(p, 'Telefone copiado')}
                      title="Copiar telefone"
                    >
                      <PhoneIcon className="size-3" aria-hidden /> {p}
                    </button>
                  ))}
                  {contact.emails
                    .filter((e) => e.toLowerCase() !== sender.toLowerCase())
                    .map((e) => (
                      <span key={e} className="text-muted-foreground flex items-center gap-1">
                        <MailIcon className="size-3" aria-hidden /> {e}
                      </span>
                    ))}
                  {safeExternalUrl(contact.url) && (
                    <a
                      href={safeExternalUrl(contact.url)}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-primary flex items-center gap-1 underline-offset-2 hover:underline"
                    >
                      Abrir no CRM <ExternalLinkIcon className="size-3" />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : data ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <p className="text-muted-foreground flex-1">
              {data.errors.length === data.searched.length
                ? 'Não foi possível consultar o CRM.'
                : `${sender} não está em ${data.searched
                    .filter((s) => !data.errors.some((e) => e.integration.id === s.id))
                    .map((s) => s.label)
                    .join(', ')}.`}
            </p>
            {leadTarget && data.errors.length < data.searched.length && (
              <Button size="sm" variant="outline" onClick={() => void registerLead()} disabled={sendingLead}>
                {sendingLead ? <Loader2Icon className="animate-spin" /> : <UserPlusIcon />} Cadastrar lead no{' '}
                {leadTarget.label}
              </Button>
            )}
          </div>
        ) : null}

        {!matches.length && !loading && leadTarget && contactSources.length === 0 && (
          <Button size="sm" variant="outline" onClick={() => void registerLead()} disabled={sendingLead}>
            {sendingLead ? <Loader2Icon className="animate-spin" /> : <UserPlusIcon />} Cadastrar remetente
            como lead no {leadTarget.label}
          </Button>
        )}

        {data?.errors.map((e) => (
          <p key={e.integration.id} className="text-muted-foreground text-xs">
            <strong>{e.integration.label}:</strong> {e.message}
          </p>
        ))}
      </CardContent>
    </Card>
  );
}
