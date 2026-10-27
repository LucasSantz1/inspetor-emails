import { toast } from 'sonner';
import { create } from 'zustand';
import type { ClientMailRequest, IncomingProtocol, MailAction, ServerEndpoint } from '@/shared/mail-api';
import { signatureLogo } from '@/services/mail/signature-logo';
import { MAIL_LIMITS } from '@/shared/mail-limits';
import { callMail, MailApiError } from '@/services/mail/api-client';
import {
  emptyDraft,
  insertSignature,
  locateSignature,
  parseRecipients,
  replaceSignature,
  type ComposeDraft,
} from '@/services/mail/compose';
import { connectionFor, protocolOf } from '@/services/mail/connection';
import {
  localInputFromServer,
  localInputOf,
  serverAccountsApi,
  serverAccountsEnabled,
  toServerInput,
} from '@/services/mail/server-accounts';
import { reconcileMailboxes, syncFolder, type SyncProgress } from '@/services/mail/sync';
import {
  accountRepository,
  folderRepository,
  type AccountRepository,
  type AccountSignature,
  type Folder,
  type FolderRepository,
  type MailAccount,
  type MailAccountInput,
} from '@/storage';
import { useFoldersStore } from './folders-store';
import { canDo, useAuthStore } from './auth-store';
import { useTeamStore } from './team-store';

export interface FolderSyncState {
  readonly status: 'syncing' | 'error' | 'idle';
  readonly progress?: SyncProgress;
  readonly error?: string;
  /** Mensagens no servidor ainda não baixadas (mais antigas). */
  readonly notDownloaded?: number;
}

export interface AccountFormValues {
  readonly signature?: AccountSignature;
  readonly label: string;
  readonly displayName: string;
  readonly email: string;
  readonly password: string;
  readonly protocol: IncomingProtocol;
  readonly imap: ServerEndpoint;
  readonly smtp: ServerEndpoint;
  readonly allowInvalidCertificate: boolean;
}

interface AccountsState {
  accounts: MailAccount[];
  loaded: boolean;
  sync: Record<string, FolderSyncState>;
  /** Abre o pedido do código de acesso da equipe. */
  accessCodeRequested: boolean;
  composer: ComposeDraft | null;
  sending: boolean;

  loadAccounts(): Promise<void>;
  syncServerAccounts(): Promise<void>;
  /** PRD-02: caixas da equipe em que a pessoa participa viram contas aqui (e saem quando ela sai). */
  syncSharedInboxes(): Promise<void>;
  /** Testa a conexão e salva. Lança `MailApiError` com mensagem amigável se falhar. */
  saveAccount(values: AccountFormValues, id?: string): Promise<MailAccount>;
  removeAccount(id: string): Promise<void>;
  refreshMailboxes(accountId: string, options?: { silent?: boolean }): Promise<void>;
  syncFolder(folderId: string, options?: { older?: boolean; silent?: boolean }): Promise<void>;
  act(
    folderId: string,
    emailIds: readonly string[],
    action: MailAction,
    destination?: string,
  ): Promise<boolean>;
  /**
   * Pastas no servidor, como no Thunderbird: criar (no nível de cima ou dentro de outra), renomear
   * e apagar. Devolve a pasta criada/renomeada, já na lista.
   */
  createMailbox(accountId: string, name: string, parentFolderId?: string): Promise<Folder | null>;
  renameMailbox(folderId: string, name: string): Promise<Folder | null>;
  deleteMailbox(folderId: string): Promise<boolean>;
  openComposer(draft?: Partial<ComposeDraft>): void;
  updateComposer(patch: Partial<ComposeDraft>): void;
  closeComposer(): void;
  send(): Promise<boolean>;
  setAccessCodeRequested(open: boolean): void;
}

const ACTION_LABEL: Record<MailAction, string> = {
  seen: 'Marcada como lida',
  unseen: 'Marcada como não lida',
  junk: 'Movida para Spam',
  trash: 'Movida para a Lixeira',
  archive: 'Arquivada',
  move: 'Movida',
  delete: 'Excluída',
};

export function createAccountsStore(accountsRepo: AccountRepository, foldersRepo: FolderRepository) {
  /** Última conta usada no "De" nesta aba. */
  let lastFromAccount: string | null = null;
  return create<AccountsState>()((set, get) => {
    const folders = () => useFoldersStore.getState();

    /** Trata erros da API de forma consistente: pede o código de acesso se for o caso. */
    const report = (e: unknown, title: string): string => {
      const message = e instanceof Error ? e.message : String(e);
      if (e instanceof MailApiError && e.code === 'ACCESS_DENIED') set({ accessCodeRequested: true });
      toast.error(title, { description: message });
      return message;
    };

    const accountOf = (folderId: string) => {
      const folder = folders().folders.find((f) => f.id === folderId);
      const account = folder?.source
        ? get().accounts.find((a) => a.id === folder.source!.accountId)
        : undefined;
      return { folder, account };
    };

    /** Pede ao servidor e atualiza a lista de pastas da conta com a resposta. */
    const manageMailbox = async (
      accountId: string,
      op: ClientMailRequest<'folder'>['folder'],
    ): Promise<Folder | null | undefined> => {
      const account = get().accounts.find((a) => a.id === accountId);
      if (!account) return undefined;
      try {
        const r = await callMail('folder', { account: await connectionFor(account), folder: op });
        const mirrored = await reconcileMailboxes(accountId, r.mailboxes, foldersRepo);
        await folders().loadFolders();
        const label = { create: 'Pasta criada', rename: 'Pasta renomeada', delete: 'Pasta apagada' }[op.do];
        toast.success(
          label,
          op.do === 'delete' ? { description: 'As mensagens dela foram para a Lixeira.' } : {},
        );
        return r.path ? (mirrored.find((f) => f.source?.path === r.path) ?? null) : null;
      } catch (e) {
        report(e, 'Não foi possível mudar a pasta');
        throw e;
      }
    };

    const setSync = (folderId: string, state: FolderSyncState) =>
      set((s) => ({ sync: { ...s.sync, [folderId]: state } }));

    return {
      accounts: [],
      loaded: false,
      sync: {},
      accessCodeRequested: false,
      composer: null,
      sending: false,

      async loadAccounts() {
        set({ accounts: await accountsRepo.listAccounts(), loaded: true });
        if (serverAccountsEnabled()) await get().syncServerAccounts();
      },

      /**
       * PLT-08: leva para o servidor as senhas que estavam neste navegador, traz as contas que a
       * pessoa conectou em outro aparelho e avisa das que não estão mais no servidor.
       */
      async syncServerAccounts() {
        let moved = 0;
        const migrated = new Set<string>();
        try {
          const stored = await serverAccountsApi.mailAccounts();
          for (const a of get().accounts) {
            if (a.serverId || !a.secret) continue;
            const password = await accountsRepo.readPassword(a);
            const { id: serverId } = await serverAccountsApi.saveMailAccount(toServerInput(a, { password }));
            await accountsRepo.saveAccount(localInputOf(a, serverId), a.id);
            migrated.add(serverId);
            moved++;
          }
          const known = new Set(
            get()
              .accounts.map((a) => a.serverId)
              .filter(Boolean),
          );
          const added: string[] = [];
          for (const s of stored) {
            if (known.has(s.id)) continue;
            added.push((await accountsRepo.saveAccount(localInputFromServer(s))).id);
          }
          // Não está mais no servidor (desconectada em outro aparelho, ou servidor reinstalado). Nada
          // é apagado sozinho: as mensagens deste navegador continuam; a pessoa decide se remove.
          const onServer = new Set(stored.map((s) => s.id));
          const gone = get().accounts.filter(
            (a) => a.serverId && !onServer.has(a.serverId) && !migrated.has(a.serverId),
          );
          for (const a of gone)
            toast.warning(`A conta ${a.email} não está mais no servidor`, {
              description:
                'Foi desconectada em outro aparelho ou o servidor foi reinstalado. As mensagens deste navegador continuam aqui; para voltar a receber, conecte de novo.',
              duration: 15_000,
              action: { label: 'Remover daqui', onClick: () => void get().removeAccount(a.id) },
            });
          if (moved || added.length) set({ accounts: await accountsRepo.listAccounts() });
          for (const id of added) await get().refreshMailboxes(id, { silent: true });
          await get().syncSharedInboxes();
          if (moved)
            toast.success('Senhas dos e-mails protegidas no servidor', {
              description: 'Agora elas ficam cifradas no servidor da empresa e não neste navegador.',
            });
        } catch {
          /* sem servidor agora: tenta de novo na próxima abertura */
        }
      },

      async syncSharedInboxes() {
        let inboxes;
        try {
          inboxes = (await useTeamStore.getState().loadInboxes()).filter((i) => i.participo);
        } catch {
          return;
        }
        const local = get().accounts.filter((a) => a.sharedId);
        const added: string[] = [];
        for (const inbox of inboxes) {
          const input = {
            label: inbox.rotulo,
            displayName: inbox.nomeExibicao,
            email: inbox.email,
            protocol: 'imap' as const,
            imap: inbox.imap,
            smtp: inbox.smtp,
            allowInvalidCertificate: inbox.allowInvalidCertificate,
            ...(inbox.signature ? { signature: inbox.signature } : {}),
            sharedId: inbox.id,
          };
          const existing = local.find((a) => a.sharedId === inbox.id);
          if (!existing) added.push((await accountsRepo.saveAccount(input)).id);
          else if (
            existing.label !== input.label ||
            existing.displayName !== input.displayName ||
            existing.email !== input.email ||
            JSON.stringify(existing.signature ?? null) !== JSON.stringify(input.signature ?? null)
          )
            await accountsRepo.saveAccount(input, existing.id);
        }
        // Saiu da caixa (ou ela foi removida): a cópia das mensagens neste navegador sai junto.
        const kept = new Set(inboxes.map((i) => i.id));
        const removed = local.filter((a) => !kept.has(a.sharedId!));
        const active = folders().folders.find((f) => f.id === folders().activeFolderId);
        for (const a of removed) {
          if (active?.source?.accountId === a.id) await folders().openFolder(null);
          await accountsRepo.deleteAccount(a.id);
          toast.info(`Você não participa mais da caixa ${a.email}`, {
            description: 'As mensagens dela foram tiradas deste navegador.',
          });
        }
        set({ accounts: await accountsRepo.listAccounts() });
        if (removed.length) await folders().loadFolders();
        for (const id of added) await get().refreshMailboxes(id, { silent: true });
        for (const inbox of inboxes) void useTeamStore.getState().loadConversations(inbox.id);
        void useTeamStore.getState().loadMentions();
      },

      async saveAccount(values, id) {
        const existing = id ? get().accounts.find((a) => a.id === id) : undefined;
        const onServer = serverAccountsEnabled();
        // Senha: a digitada agora, ou a guardada neste navegador (contas de antes do PLT-08).
        const password =
          values.password || (existing?.secret ? await accountsRepo.readPassword(existing) : '');
        const base = {
          email: values.email.trim(),
          protocol: values.protocol,
          imap: values.imap,
          smtp: values.smtp,
          allowInvalidCertificate: values.allowInvalidCertificate,
        };
        const signature = values.signature?.text.trim()
          ? { text: values.signature.text.trim().slice(0, 1000), withLogo: values.signature.withLogo }
          : undefined;
        let verified;
        let serverId = existing?.serverId;
        try {
          if (password) verified = await callMail('verify', { account: { ...base, password } });
          if (onServer) {
            // PLT-08: a senha vai para o servidor (cifrada lá) e este navegador fica só com o id.
            serverId = (
              await serverAccountsApi.saveMailAccount(
                toServerInput(
                  {
                    ...base,
                    label: values.label.trim() || base.email.split('@')[0] || 'Conta',
                    displayName: values.displayName.trim(),
                    signature,
                  },
                  { id: serverId, password: password || undefined },
                ),
              )
            ).id;
            verified ??= await callMail('verify', { account: { contaServidor: serverId } });
          }
          if (!verified) throw new MailApiError('BAD_REQUEST', 'Informe a senha da conta.');
        } catch (e) {
          if (e instanceof MailApiError && e.code === 'ACCESS_DENIED') set({ accessCodeRequested: true });
          throw e;
        }
        const connection = base;
        const input: MailAccountInput = {
          label: values.label.trim() || values.email.split('@')[0] || 'Conta',
          displayName: values.displayName.trim(),
          email: connection.email,
          protocol: values.protocol,
          imap: values.imap,
          smtp: values.smtp,
          allowInvalidCertificate: values.allowInvalidCertificate,
          ...(values.signature?.text.trim()
            ? {
                signature: {
                  text: values.signature.text.trim().slice(0, 1000),
                  withLogo: values.signature.withLogo,
                },
              }
            : {}),
          ...(onServer && serverId ? { serverId } : values.password ? { password: values.password } : {}),
        };
        const account = await accountsRepo.saveAccount(input, id);
        set((s) => ({
          accounts: id ? s.accounts.map((a) => (a.id === id ? account : a)) : [...s.accounts, account],
        }));
        const mirrored = await reconcileMailboxes(account.id, verified.mailboxes, foldersRepo);
        await folders().loadFolders();
        if (!id) {
          const inbox = mirrored.find((f) => f.source?.specialUse === 'inbox') ?? mirrored[0];
          if (inbox) {
            await folders().openFolder(inbox.id);
            void get().syncFolder(inbox.id);
          }
        }
        return account;
      },

      async removeAccount(id) {
        const active = folders().folders.find((f) => f.id === folders().activeFolderId);
        const serverId = get().accounts.find((a) => a.id === id)?.serverId;
        if (serverId && serverAccountsEnabled())
          await serverAccountsApi.removeMailAccount(serverId).catch(() => {});
        await accountsRepo.deleteAccount(id);
        set((s) => ({ accounts: s.accounts.filter((a) => a.id !== id) }));
        if (active?.source?.accountId === id) await folders().openFolder(null);
        await folders().loadFolders();
      },

      async refreshMailboxes(accountId, { silent = false } = {}) {
        const account = get().accounts.find((a) => a.id === accountId);
        if (!account) return;
        try {
          const { mailboxes } = await callMail('mailboxes', { account: await connectionFor(account) });
          await reconcileMailboxes(accountId, mailboxes, foldersRepo);
          await folders().loadFolders();
          if (!silent) toast.success('Pastas atualizadas');
        } catch (e) {
          if (!silent) report(e, `Não foi possível atualizar as pastas de ${account.email}`);
        }
      },

      async syncFolder(folderId, { older = false, silent = false } = {}) {
        if (get().sync[folderId]?.status === 'syncing') return;
        const { folder, account } = accountOf(folderId);
        if (!folder || !account) return;
        setSync(folderId, { status: 'syncing', notDownloaded: get().sync[folderId]?.notDownloaded });
        try {
          const result = await syncFolder(folder, await connectionFor(account), {
            repo: foldersRepo,
            older,
            onProgress: (progress) => setSync(folderId, { status: 'syncing', progress }),
          });
          setSync(folderId, { status: 'idle', notDownloaded: result.notDownloaded });
          if (folders().activeFolderId === folderId) await folders().refreshActive();
          else await folders().loadFolders();
          if (!silent && result.added) toast.success(`${result.added} mensagem(ns) nova(s)`);
        } catch (e) {
          const message = silent
            ? e instanceof Error
              ? e.message
              : String(e)
            : report(e, 'Falha ao sincronizar');
          setSync(folderId, { status: 'error', error: message });
        }
      },

      async act(folderId, emailIds, action, destination) {
        const { folder, account } = accountOf(folderId);
        if (!folder?.source || !account || !emailIds.length) return false;
        const emails = folders().emails.filter((e) => emailIds.includes(e.id) && e.meta.remote);
        const uids = emails.map((e) => e.meta.remote!.uid);
        if (!uids.length) return false;

        // Marcar lida/não lida: atualiza a tela na hora (otimista).
        const optimistic = action === 'seen' || action === 'unseen';
        if (optimistic) {
          folders().patchEmails(emailIds, (e) => {
            const flags = new Set(e.meta.remote!.flags);
            if (action === 'seen') flags.add('\\Seen');
            else flags.delete('\\Seen');
            return { ...e, meta: { ...e.meta, remote: { ...e.meta.remote!, flags: [...flags] } } };
          });
        }
        try {
          const connection = await connectionFor(account);
          let movedTo: string | null = null;
          // POP3 não guarda "lida" no servidor: o estado fica só neste navegador.
          const localOnly = optimistic && protocolOf(account) === 'pop3';
          for (let i = 0; i < uids.length && !localOnly; i += 500) {
            const result = await callMail('action', {
              account: connection,
              mailbox: folder.source.path,
              uids: uids.slice(i, i + 500),
              action,
              destination,
            });
            movedTo = result.movedTo ?? movedTo;
          }
          if (optimistic) {
            await foldersRepo.updateRemoteFlags(
              folderId,
              new Map(
                emails.map((e) => {
                  const flags = new Set(e.meta.remote!.flags);
                  if (action === 'seen') flags.add('\\Seen');
                  else flags.delete('\\Seen');
                  return [e.meta.remote!.uid, [...flags]] as const;
                }),
              ),
            );
          } else {
            await foldersRepo.deleteRemoteMessages(folderId, uids);
            await folders().refreshActive();
            toast.success(
              `${uids.length > 1 ? `${uids.length} mensagens` : 'Mensagem'} — ${ACTION_LABEL[action].toLowerCase()}`,
            );
            // O servidor pode ter criado a pasta de destino (ex.: Spam): atualiza a lista e as contagens.
            const findTarget = () =>
              folders().folders.find((f) => f.source?.accountId === account.id && f.source.path === movedTo);
            if (movedTo && !findTarget()) await get().refreshMailboxes(account.id, { silent: true });
            const target = findTarget();
            void get().syncFolder(folderId, { silent: true });
            if (target) void get().syncFolder(target.id, { silent: true });
          }
          return true;
        } catch (e) {
          report(e, 'Não foi possível concluir a ação no servidor');
          if (optimistic) await folders().refreshActive();
          return false;
        }
      },

      async createMailbox(accountId, name, parentFolderId) {
        const parent = parentFolderId ? folders().folders.find((f) => f.id === parentFolderId) : undefined;
        return (
          (await manageMailbox(accountId, {
            do: 'create',
            name,
            ...(parent?.source ? { parent: parent.source.path } : {}),
          })) ?? null
        );
      },

      async renameMailbox(folderId, name) {
        const { folder, account } = accountOf(folderId);
        if (!folder?.source || !account) return null;
        const wasActive = folders().activeFolderId === folderId;
        const renamed =
          (await manageMailbox(account.id, { do: 'rename', path: folder.source.path, name })) ?? null;
        // O caminho mudou: a pasta é espelhada de novo (as mensagens vêm do servidor).
        if (renamed && wasActive) {
          await folders().openFolder(renamed.id);
          void get().syncFolder(renamed.id, { silent: true });
        }
        return renamed;
      },

      async deleteMailbox(folderId) {
        const { folder, account } = accountOf(folderId);
        if (!folder?.source || !account) return false;
        if (folders().activeFolderId === folderId) await folders().openFolder(null);
        return (await manageMailbox(account.id, { do: 'delete', path: folder.source.path })) !== undefined;
      },

      openComposer(draft = {}) {
        // PLT-07: auditor só consulta. O servidor recusaria o envio; aqui só avisamos antes.
        if (!canDo(useAuthStore.getState(), 'email.enviar')) {
          toast.info('Seu cargo (auditor) só consulta', {
            description: 'Para responder ou escrever, peça a um administrador para mudar o seu cargo.',
          });
          return;
        }
        // "De" padrão: a conta da pasta aberta (cada conta com os seus enviados); senão, a última
        // usada; senão, a primeira.
        const has = (id: string | null | undefined) => !!id && get().accounts.some((a) => a.id === id);
        const active = folders().folders.find((f) => f.id === folders().activeFolderId);
        const fallback =
          (has(active?.source?.accountId) ? active!.source!.accountId : null) ??
          (has(lastFromAccount) ? lastFromAccount : null) ??
          get().accounts[0]?.id ??
          null;
        const base = { ...emptyDraft(fallback), ...draft, accountId: draft.accountId ?? fallback };
        // PRD-10: a assinatura da conta entra antes do texto citado (dá para editar ou apagar).
        const signature = get()
          .accounts.find((a) => a.id === base.accountId)
          ?.signature?.text.trim();
        set({
          composer:
            signature && draft.signature === undefined
              ? { ...base, body: insertSignature(base.body, signature), signature }
              : base,
        });
      },

      updateComposer(patch) {
        const current = get().composer;
        if (!current) return;
        if (patch.accountId && patch.accountId !== current.accountId && patch.body === undefined) {
          // Mudou o "De": troca a assinatura de uma conta pela da outra.
          const next =
            get()
              .accounts.find((a) => a.id === patch.accountId)
              ?.signature?.text.trim() ?? '';
          set({
            composer: {
              ...current,
              ...patch,
              body: replaceSignature(current.body, current.signature, next),
              signature: next || undefined,
            },
          });
          return;
        }
        set({ composer: { ...current, ...patch } });
      },

      closeComposer() {
        set({ composer: null });
      },

      async send() {
        const draft = get().composer;
        const account = draft && get().accounts.find((a) => a.id === draft.accountId);
        if (!draft || !account) return false;
        const to = parseRecipients(draft.to);
        const cc = parseRecipients(draft.cc);
        const bcc = parseRecipients(draft.bcc);
        const invalid = [...to.invalid, ...cc.invalid, ...bcc.invalid];
        if (invalid.length) {
          toast.error('Endereço inválido', { description: invalid.join(', ') });
          return false;
        }
        if (!to.valid.length) {
          toast.error('Informe pelo menos um destinatário');
          return false;
        }
        const totalAttachments = draft.attachments.reduce((n, a) => n + a.size, 0);
        if (totalAttachments > MAIL_LIMITS.maxAttachmentsTotalBytes) {
          toast.error('Anexos grandes demais', { description: 'O limite é 3 MB no total.' });
          return false;
        }
        set({ sending: true });
        try {
          const range = account.signature?.withLogo ? locateSignature(draft.body, draft.signature) : null;
          const logo = range ? await signatureLogo() : null;
          const result = await callMail('send', {
            account: await connectionFor(account),
            message: {
              fromName: account.displayName || undefined,
              to: to.valid,
              cc: cc.valid,
              bcc: bcc.valid,
              subject: draft.subject,
              text: draft.body,
              inReplyTo: draft.inReplyTo,
              references: draft.references ? [...draft.references] : undefined,
              attachments: draft.attachments.map((a) => ({
                filename: a.name,
                contentType: a.type,
                contentBase64: a.base64,
              })),
              signature: range && logo ? { ...range, logo } : undefined,
            },
          });
          set({ composer: null });
          lastFromAccount = account.id;
          toast.success(`E-mail enviado por ${account.email}`, {
            description: result.savedTo
              ? 'Uma cópia foi salva em “Enviados”.'
              : protocolOf(account) === 'pop3'
                ? 'Contas POP3 não guardam cópia dos enviados no servidor.'
                : 'Não foi possível salvar cópia em “Enviados”.',
          });
          const sent = folders().folders.find(
            (f) => f.source?.accountId === account.id && f.source.specialUse === 'sent',
          );
          if (sent) void get().syncFolder(sent.id, { silent: true });
          return true;
        } catch (e) {
          report(e, 'O e-mail não foi enviado');
          return false;
        } finally {
          set({ sending: false });
        }
      },

      setAccessCodeRequested(open) {
        set({ accessCodeRequested: open });
      },
    };
  });
}

export const useAccountsStore = createAccountsStore(accountRepository, folderRepository);
