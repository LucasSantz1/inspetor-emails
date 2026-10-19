import { create } from 'zustand';

/** Abre o diálogo de conta de qualquer lugar da interface. */
export const useAccountDialog = create<{
  open: boolean;
  editingId: string | null;
  show(editingId?: string | null): void;
  hide(): void;
}>()((set) => ({
  open: false,
  editingId: null,
  show: (editingId = null) => set({ open: true, editingId }),
  hide: () => set({ open: false, editingId: null }),
}));
