import { useEffect } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { AccessCodeDialog } from '@/features/accounts/access-code-dialog';
import { AccountDialog } from '@/features/accounts/account-dialog';
import { ComposeDialog } from '@/features/compose/compose-dialog';
import { TooltipProvider } from '@/components/ui/tooltip';
import { FolderWorkspace } from '@/features/folders/folder-workspace';
import { DropOverlay } from '@/features/import/drop-overlay';
import { FilePickersProvider } from '@/features/import/file-pickers';
import { ImportProgress } from '@/features/import/import-progress';
import { Welcome } from '@/features/import/welcome';
import { PropertySearchSheet } from '@/features/integrations/property-search-sheet';
import { AppShell } from '@/features/layout/app-shell';
import { useHashRoute } from '@/features/layout/use-hash-route';
import { useApplyAppearance } from '@/features/theme/use-appearance';
import { useApplyTheme } from '@/features/theme/use-theme';
import { useAccountsStore } from '@/state/accounts-store';
import { useFoldersStore } from '@/state/folders-store';
import { useIntegrationsStore } from '@/state/integrations-store';
import { useSecurityStore } from '@/state/security-store';
import { LockScreen } from '@/features/security/lock-screen';
import { useAutoLock } from '@/features/security/use-auto-lock';
import { SettingsDialog } from '@/features/settings/settings-dialog';
import { AuthScreen, FirstPasswordScreen, OtherUserScreen } from '@/features/auth/auth-screen';
import { useAuthStore } from '@/state/auth-store';
import { useLiveMailStore } from '@/state/live-mail-store';

export function App() {
  useApplyTheme();
  useApplyAppearance();
  useHashRoute();
  const loadFolders = useFoldersStore((s) => s.loadFolders);
  const loadAccounts = useAccountsStore((s) => s.loadAccounts);
  const loadIntegrations = useIntegrationsStore((s) => s.load);
  const activeFolder = useFoldersStore((s) => s.folders.find((f) => f.id === s.activeFolderId) ?? null);

  const vault = useSecurityStore((s) => s.vault);
  const initSecurity = useSecurityStore((s) => s.init);
  const authMode = useAuthStore((s) => s.mode);
  const user = useAuthStore((s) => s.user);
  const otherUser = useAuthStore((s) => s.otherUser);
  const initAuth = useAuthStore((s) => s.init);
  useAutoLock();
  // Login da equipe (quando ligado) vem primeiro; depois o cofre é conferido antes de qualquer
  // leitura. Bloqueado ou sem login, nada é carregado do banco do navegador.
  const signedIn =
    authMode === 'codigo' || (authMode === 'login' && !!user && !user.trocarSenha && !otherUser);
  const ready = signedIn && !!vault && (!vault.enabled || vault.unlocked);

  useEffect(() => {
    void initSecurity();
    void initAuth();
  }, [initSecurity, initAuth]);

  useEffect(() => {
    if (!ready) return;
    void loadFolders();
    void loadAccounts();
    void loadIntegrations();
  }, [ready, loadFolders, loadAccounts, loadIntegrations]);

  // PLT-09: com o login da equipe, o canal de eventos avisa e-mail novo na hora. Reabre quando muda
  // a lista de contas guardadas no servidor (o servidor passa a vigiar a conta nova).
  const serverAccounts = useAccountsStore((s) =>
    s.accounts
      .map((a) => a.serverId)
      .filter(Boolean)
      .sort()
      .join(','),
  );
  useEffect(() => {
    if (!ready || authMode !== 'login' || !serverAccounts) return;
    const live = useLiveMailStore.getState();
    live.start();
    return () => live.stop();
  }, [ready, authMode, serverAccounts]);

  if (!vault || authMode === 'carregando') return null;
  if (authMode === 'login' && (!user || user.trocarSenha || otherUser)) {
    return (
      <TooltipProvider>
        {!user ? <AuthScreen /> : user.trocarSenha ? <FirstPasswordScreen /> : <OtherUserScreen />}
        <Toaster position="bottom-right" richColors closeButton />
      </TooltipProvider>
    );
  }
  if (!ready) {
    return (
      <TooltipProvider>
        <LockScreen />
        <Toaster position="bottom-right" richColors closeButton />
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <FilePickersProvider>
        <AppShell>
          {activeFolder ? <FolderWorkspace key={activeFolder.id} folder={activeFolder} /> : <Welcome />}
        </AppShell>
        <DropOverlay />
        <AccountDialog />
        <AccessCodeDialog />
        <ComposeDialog />
        <PropertySearchSheet />
        <SettingsDialog />
        <ImportProgress />
        <Toaster position="bottom-right" richColors closeButton />
      </FilePickersProvider>
    </TooltipProvider>
  );
}
