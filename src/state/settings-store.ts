/**
 * Configurações num lugar só (engrenagem): qual seção está aberta. As outras partes do app abrem
 * a seção certa por aqui (ex.: "Configurar CRM" no cartão do contato abre "Integrações").
 */
import { create } from 'zustand';

export type SettingsSection =
  'conta' | 'email' | 'equipe' | 'caixas' | 'aparencia' | 'integracoes' | 'seguranca' | 'auditoria' | 'sobre';

interface SettingsState {
  /** Seção aberta, ou null com as configurações fechadas. */
  section: SettingsSection | null;
  /**
   * Aberto pela engrenagem (sem seção pedida): no celular mostra primeiro a lista de seções.
   * Aberto direto numa seção: mostra a seção.
   */
  showMenu: boolean;
  openSettings(section?: SettingsSection): void;
  goTo(section: SettingsSection): void;
  backToMenu(): void;
  closeSettings(): void;
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  section: null,
  showMenu: false,
  openSettings: (section) => set({ section: section ?? 'conta', showMenu: !section }),
  goTo: (section) => set({ section, showMenu: false }),
  backToMenu: () => set({ showMenu: true }),
  closeSettings: () => set({ section: null, showMenu: false }),
}));
