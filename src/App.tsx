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
import { companyEventHooks, useLiveMailStore } from '@/state/live-mail-store';
import { useCompanyStore } from '@/state/company-store';
import { installTeamHooks } from '@/features/team/team-hooks';
import { PolicyGate } from '@/features/team/policy-gate';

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

  // PLT-16 e SEC-10: tema e política da empresa. Carregam logo depois do login (antes do cofre
  // abrir, para a política valer até na tela de desbloqueio) e de novo quando o administrador muda.
  const companyOn = authMode === 'login' && signedIn;
  useEffect(() => {
    if (!companyOn) return;
    void useCompanyStore.getState().load();
    installTeamHooks();
    companyEventHooks.onCompanyChange = () => void useCompanyStore.getState().load();
    // Cofre ligado/desligado ou tempo de bloqueio mudou: conta para o relatório da empresa.
    const unsubscribe = useSecurityStore.subscribe((s, prev) => {
      if (s.vault?.enabled !== prev.vault?.enabled || s.autoLockMinutes !== prev.autoLockMinutes)
        void useCompanyStore.getState().report();
    });
    return () => {
      unsubscribe();
      companyEventHooks.onCompanyChange = undefined;
    };
  }, [companyOn]);
  const policyBlocks = useCompanyStore(
    (s) => companyOn && !!s.policy?.exigirCofre && !!vault && !vault.enabled,
  );

  // PLT-09: com o login da equipe, o canal de eventos avisa e-mail novo na hora. Reabre quando muda
  // a lista de contas guardadas no servidor (o servidor passa a vigiar a conta nova).
  const serverAccounts = useAccountsStore((s) =>
    s.accounts
      .map((a) => a.serverId)
      .filter(Boolean)
      .sort()
      .join(','),
  );
  // Sempre com o login da equipe: além do e-mail novo, o canal traz os avisos da equipe (caixa
  // compartilhada, menções, tema e política).
  useEffect(() => {
    if (!ready || authMode !== 'login') return;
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
  if (policyBlocks) {
    return (
      <TooltipProvider>
        <PolicyGate />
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
