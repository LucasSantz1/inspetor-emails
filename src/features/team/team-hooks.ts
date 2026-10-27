/**
 * Ligações da caixa da equipe com o resto do app: o aviso de menção abre a conversa certa; mudou a
 * lista de caixas (alguém entrou ou saiu), as contas da barra lateral acompanham.
 */
import { emailConversationKey } from '@/services/team/conversation';
import { useAccountsStore } from '@/state/accounts-store';
import { useFoldersStore } from '@/state/folders-store';
import { teamHooks } from '@/state/team-store';
import { useViewStore } from '@/state/view-store';

export async function openConversation(caixa: string, chave: string) {
  const account = useAccountsStore.getState().accounts.find((a) => a.sharedId === caixa);
  if (!account) return;
  const folders = useFoldersStore.getState();
  const inbox = folders.folders.find(
    (f) => f.source?.accountId === account.id && f.source.specialUse === 'inbox',
  );
  if (!inbox) return;
  if (folders.activeFolderId !== inbox.id) await folders.openFolder(inbox.id);
  // A pasta carrega as mensagens em seguida: procura a da conversa (a mais recente).
  for (let i = 0; i < 40; i++) {
    const match = useFoldersStore
      .getState()
      .emails.filter((e) => emailConversationKey(e) === chave)
      .sort((a, b) => (b.parsed.date?.getTime() ?? 0) - (a.parsed.date?.getTime() ?? 0))[0];
    if (match) {
      useViewStore.getState().selectEmail(match.id);
      return;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
}

let installed = false;
export function installTeamHooks() {
  if (installed) return;
  installed = true;
  teamHooks.openConversation = (caixa, chave) => void openConversation(caixa, chave);
  teamHooks.inboxesChanged = () => void useAccountsStore.getState().syncSharedInboxes();
}
