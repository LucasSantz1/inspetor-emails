/**
 * Estado do login da equipe (PLT-05). Sem servidor com banco, fica no modo "código de acesso" e o
 * app funciona como antes.
 */
import { create } from 'zustand';
import { authApi, type AuthUser, type LoginOffReason } from '@/services/auth/auth-api';
import { onSessionExpired } from '@/services/mail/api-client';
import { useSettingsStore } from './settings-store';
import { pode, type Permissao } from '@/shared/permissions';

const LAST_USER_KEY = 'inspetor:ultimo-usuario';

export type AuthMode = 'carregando' | 'codigo' | 'login';

interface AuthState {
  mode: AuthMode;
  needsSetup: boolean;
  user: AuthUser | null;
  /** A sessão terminou enquanto o app estava aberto. */
  expired: boolean;
  /** Este navegador guarda dados de outra pessoa (precisa apagar antes de seguir). */
  otherUser: { id: string; nome: string } | null;
  /** Modo código de acesso: por que o login da equipe está desligado (para a tela explicar). */
  loginOff: { motivo: LoginOffReason; detalhe?: string } | null;

  init(): Promise<void>;
  refresh(): Promise<void>;
  logout(): Promise<void>;
  acceptLocalData(): void;
  openTeam(): void;
  openProfile(): void;
}

function readLastUser(): { id: string; nome: string } | null {
  try {
    const raw = localStorage.getItem(LAST_USER_KEY);
    return raw ? (JSON.parse(raw) as { id: string; nome: string }) : null;
  } catch {
    return null;
  }
}

export function rememberUser(user: AuthUser) {
  try {
    localStorage.setItem(LAST_USER_KEY, JSON.stringify({ id: user.id, nome: user.nome }));
  } catch {
    /* sem armazenamento: segue */
  }
}

export const useAuthStore = create<AuthState>()((set, get) => {
  const apply = async () => {
    const status = await authApi.status();
    if (status.mode === 'codigo')
      return set({
        mode: 'codigo',
        user: null,
        needsSetup: false,
        loginOff: {
          motivo: status.motivo ?? 'sem-banco',
          ...(status.detalhe ? { detalhe: status.detalhe } : {}),
        },
      });
    const user = status.user;
    const last = readLastUser();
    const otherUser = user && last && last.id !== user.id ? last : null;
    if (user && !otherUser) rememberUser(user);
    set({ mode: 'login', needsSetup: status.needsSetup, user, otherUser, expired: false, loginOff: null });
  };

  return {
    mode: 'carregando',
    needsSetup: false,
    user: null,
    expired: false,
    otherUser: null,
    loginOff: null,

    async init() {
      onSessionExpired(() => {
        if (get().mode === 'login' && get().user) set({ user: null, expired: true });
      });
      await apply();
    },
    refresh: apply,
    async logout() {
      await authApi.logout().catch(() => {});
      useSettingsStore.getState().closeSettings();
      set({ user: null, expired: false });
    },
    /** Depois de apagar os dados da outra pessoa, este navegador passa a ser da pessoa atual. */
    acceptLocalData() {
      const user = get().user;
      if (user) rememberUser(user);
      set({ otherUser: null });
    },
    openTeam: () => useSettingsStore.getState().openSettings('equipe'),
    openProfile: () => useSettingsStore.getState().openSettings('conta'),
  };
});

/**
 * O cargo permite? Sem login da equipe (código de acesso) não há cargos: tudo liberado. A decisão
 * de verdade é do servidor; isto só esconde o que não dá para usar.
 */
export function canDo(state: Pick<AuthState, 'mode' | 'user'>, permissao: Permissao): boolean {
  if (state.mode !== 'login') return true;
  const user = state.user;
  if (!user) return false;
  return user.permissoes ? user.permissoes.includes(permissao) : pode(user.cargo, permissao);
}

export const useCan = (permissao: Permissao) => useAuthStore((s) => canDo(s, permissao));
