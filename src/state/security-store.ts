import { create } from 'zustand';
import { useSettingsStore } from './settings-store';
import { wipeBrowserData } from '@/services/security/wipe';
import { vaultRepository, type StorageSummary, type VaultRepository, type VaultStatus } from '@/storage';

export const SECURITY_SETTINGS_KEY = 'inspetor:seguranca';
export const AUTO_LOCK_OPTIONS = [5, 15, 30, 60, 0] as const;
export const DEFAULT_AUTO_LOCK_MINUTES = 15;

interface SecuritySettings {
  readonly autoLockMinutes: number;
}

function readSettings(): SecuritySettings {
  try {
    const raw = JSON.parse(
      localStorage.getItem(SECURITY_SETTINGS_KEY) ?? 'null',
    ) as Partial<SecuritySettings> | null;
    const m = Number(raw?.autoLockMinutes);
    return {
      autoLockMinutes: (AUTO_LOCK_OPTIONS as readonly number[]).includes(m) ? m : DEFAULT_AUTO_LOCK_MINUTES,
    };
  } catch {
    return { autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES };
  }
}

interface SecurityState {
  /** `null` enquanto confere o estado do cofre na abertura. */
  vault: VaultStatus | null;
  autoLockMinutes: number;
  summary: StorageSummary | null;

  init(): Promise<void>;
  unlock(passphrase: string): Promise<void>;
  enable(passphrase: string, onProgress?: (done: number, total: number) => void): Promise<void>;
  changePassphrase(current: string, next: string): Promise<void>;
  /** Descarta a chave e recarrega: nada decifrado fica na memória da aba. */
  lockNow(): void;
  setAutoLock(minutes: number): void;
  refreshSummary(): Promise<void>;
  deleteOldAnalyses(days: number): Promise<number>;
  wipeAll(): Promise<void>;
  openCenter(): void;
  closeCenter(): void;
}

export function createSecurityStore(
  repo: VaultRepository = vaultRepository,
  reload: () => void = () => location.reload(),
) {
  return create<SecurityState>()((set, get) => ({
    vault: null,
    autoLockMinutes: readSettings().autoLockMinutes,
    summary: null,

    async init() {
      try {
        set({ vault: await repo.vaultStatus() });
      } catch {
        // Banco indisponível (modo privado restrito): segue sem cofre.
        set({ vault: { enabled: false, unlocked: false } });
      }
    },

    async unlock(passphrase) {
      await repo.unlockVault(passphrase);
      set({ vault: await repo.vaultStatus() });
    },

    async enable(passphrase, onProgress) {
      await repo.enableVault(passphrase, onProgress);
      set({ vault: await repo.vaultStatus() });
      await get().refreshSummary();
    },

    async changePassphrase(current, next) {
      await repo.changeVaultPassphrase(current, next);
    },

    lockNow() {
      repo.lockVault();
      reload();
    },

    setAutoLock(minutes) {
      set({ autoLockMinutes: minutes });
      try {
        localStorage.setItem(SECURITY_SETTINGS_KEY, JSON.stringify({ autoLockMinutes: minutes }));
      } catch {
        /* armazenamento indisponível */
      }
    },

    async refreshSummary() {
      try {
        set({ summary: await repo.storageSummary() });
      } catch {
        set({ summary: null });
      }
    },

    async deleteOldAnalyses(days) {
      const n = await repo.deleteFileFoldersOlderThan(days);
      await get().refreshSummary();
      return n;
    },

    async wipeAll() {
      await wipeBrowserData(repo);
      reload();
    },

    /** Abre "Segurança" nas configurações. */
    openCenter: () => {
      useSettingsStore.getState().openSettings('seguranca');
      void get().refreshSummary();
    },
    closeCenter: () => useSettingsStore.getState().closeSettings(),
  }));
}

export const useSecurityStore = createSecurityStore();
