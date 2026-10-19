/**
 * Estado do login da equipe (PLT-05). Sem servidor com banco, fica no modo "código de acesso" e o
 * app funciona como antes.
 */
import { create } from 'zustand';
import { authApi, inviteTokenFromHash, type AuthUser } from '@/services/auth/auth-api';
import { onSessionExpired } from '@/services/mail/api-client';

const LAST_USER_KEY = 'inspetor:ultimo-usuario';

export type AuthMode = 'carregando' | 'codigo' | 'login';

interface AuthState {
  mode: AuthMode;
  needsSetup: boolean;
  user: AuthUser | null;
  /** Token de convite vindo do link (`#convite=…`). */
  inviteToken: string | null;
  /** A sessão terminou enquanto o app estava aberto. */
  expired: boolean;
  /** Este navegador guarda dados de outra pessoa (precisa apagar antes de seguir). */
  otherUser: { id: string; nome: string } | null;
  teamOpen: boolean;
  profileOpen: boolean;

  init(): Promise<void>;
  refresh(): Promise<void>;
  logout(): Promise<void>;
  clearInvite(): void;
  acceptLocalData(): void;
  openTeam(): void;
  closeTeam(): void;
  openProfile(): void;
  closeProfile(): void;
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
    if (status.mode === 'codigo') return set({ mode: 'codigo', user: null, needsSetup: false });
    const user = status.user;
    const last = readLastUser();
    const otherUser = user && last && last.id !== user.id ? last : null;
    if (user && !otherUser) rememberUser(user);
    set({ mode: 'login', needsSetup: status.needsSetup, user, otherUser, expired: false });
  };

  return {
    mode: 'carregando',
    needsSetup: false,
    user: null,
    inviteToken: inviteTokenFromHash(),
    expired: false,
    otherUser: null,
    teamOpen: false,
    profileOpen: false,

    async init() {
      onSessionExpired(() => {
        if (get().mode === 'login' && get().user) set({ user: null, expired: true });
      });
      await apply();
    },
    refresh: apply,
    async logout() {
      await authApi.logout().catch(() => {});
      set({ user: null, expired: false, teamOpen: false, profileOpen: false });
    },
    clearInvite() {
      if (location.hash.startsWith('#convite='))
        history.replaceState(null, '', location.pathname + location.search);
      set({ inviteToken: null });
    },
    /** Depois de apagar os dados da outra pessoa, este navegador passa a ser da pessoa atual. */
    acceptLocalData() {
      const user = get().user;
      if (user) rememberUser(user);
      set({ otherUser: null });
    },
    openTeam: () => set({ teamOpen: true }),
    closeTeam: () => set({ teamOpen: false }),
    openProfile: () => set({ profileOpen: true }),
    closeProfile: () => set({ profileOpen: false }),
  };
});
