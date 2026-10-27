/**
 * O que a empresa define para toda a equipe (com o login da equipe):
 *
 * - PLT-16 · tema da empresa: aplicado no lugar do tema escolhido no navegador;
 * - SEC-10 · política do cofre: exigir o cofre e um tempo máximo de bloqueio automático. Cada
 *   navegador informa ao servidor como está (cofre ligado? bloqueia em quanto tempo?), para o
 *   relatório de quem cumpre. Só isso vai: nenhuma senha, nenhum dado dos e-mails.
 */
import { create } from 'zustand';
import { authApi } from '@/services/auth/auth-api';
import { deviceComplies, type VaultPolicy } from '@/shared/team-api';
import type { ThemeManifest } from '@/themes';
import { useAppearanceStore } from './appearance-store';
import { AUTO_LOCK_OPTIONS, useSecurityStore } from './security-store';

export const DEVICE_KEY = 'inspetor:dispositivo';

/** Id aleatório deste navegador (sem dado pessoal), para o relatório não contar o mesmo duas vezes. */
export function deviceId(): string {
  try {
    const known = localStorage.getItem(DEVICE_KEY);
    if (known && /^[A-Za-z0-9_-]{8,64}$/.test(known)) return known;
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const id = [...bytes]
      .map((b) => b.toString(36).padStart(2, '0'))
      .join('')
      .slice(0, 24);
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return 'sem-armazenamento';
  }
}

/** "Chrome no Windows": só o nome do navegador e do sistema, sem versão. */
export function browserLabel(
  ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent,
): string {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Navegador';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return os ? `${browser} no ${os}` : browser;
}

interface CompanyState {
  loaded: boolean;
  policy: VaultPolicy | null;
  theme: ThemeManifest | null;
  /** Este navegador cumpre a política? (null = ainda não conferido) */
  compliant: boolean | null;
  load(): Promise<void>;
  /** Informa ao servidor como está este navegador. */
  report(): Promise<void>;
  setTheme(theme: ThemeManifest | null): Promise<void>;
  setPolicy(policy: { exigirCofre: boolean; bloqueioMaxMin: number | null }): Promise<void>;
  reset(): void;
}

export const useCompanyStore = create<CompanyState>()((set, get) => ({
  loaded: false,
  policy: null,
  theme: null,
  compliant: null,

  async load() {
    try {
      const r = await authApi.company();
      set({ loaded: true, policy: r.politica, theme: r.tema });
      useAppearanceStore.getState().setCompanyTheme(r.tema);
      applyPolicyLimits(r.politica);
      await get().report();
    } catch {
      set({ loaded: true });
    }
  },

  async report() {
    const security = useSecurityStore.getState();
    if (!security.vault) return;
    const situation = { cofre: security.vault.enabled, bloqueioMin: security.autoLockMinutes };
    const policy = get().policy;
    if (policy) set({ compliant: deviceComplies(policy, situation) });
    try {
      const r = await authApi.reportVault({
        dispositivo: deviceId(),
        navegador: browserLabel(),
        ...situation,
      });
      set({ compliant: r.cumpre, policy: r.politica });
    } catch {
      /* sem servidor agora: informa na próxima abertura */
    }
  },

  async setTheme(theme) {
    const r = await authApi.setCompanyTheme(theme);
    set({ theme: r.tema });
    useAppearanceStore.getState().setCompanyTheme(r.tema);
  },

  async setPolicy(policy) {
    const saved = await authApi.setVaultPolicy(policy);
    set({ policy: saved });
    applyPolicyLimits(saved);
    await get().report();
  },

  reset() {
    set({ loaded: false, policy: null, theme: null, compliant: null });
  },
}));

/**
 * Bloqueio automático acima do máximo da empresa (ou "nunca") baixa sozinho para o máximo. O
 * cofre em si não é ligado sem a pessoa: ela precisa criar a senha (a tela pede).
 */
export function applyPolicyLimits(policy: VaultPolicy | null) {
  const max = policy?.bloqueioMaxMin;
  if (!max) return;
  const security = useSecurityStore.getState();
  if (security.autoLockMinutes !== 0 && security.autoLockMinutes <= max) return;
  // Só os tempos que a tela oferece; o maior que cabe no máximo da empresa.
  const allowed = AUTO_LOCK_OPTIONS.filter((m) => m > 0 && m <= max);
  security.setAutoLock(
    allowed.length ? Math.max(...allowed) : Math.min(...AUTO_LOCK_OPTIONS.filter((m) => m > 0)),
  );
}
