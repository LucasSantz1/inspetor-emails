import { create } from 'zustand';
import type { RiskLevel } from '@/core';

export type FolderView = 'overview' | 'messages';
export type SortMode = 'risk' | 'newest' | 'oldest' | 'sender';
export type LevelFilter = RiskLevel | 'all';

interface ViewState {
  view: FolderView;
  levelFilter: LevelFilter;
  query: string;
  sort: SortMode;
  selectedEmailId: string | null;
  setView(view: FolderView): void;
  setLevelFilter(filter: LevelFilter): void;
  setQuery(query: string): void;
  setSort(sort: SortMode): void;
  selectEmail(id: string | null): void;
  /** Atalho do painel: abre a lista já filtrada. */
  showMessages(filter?: LevelFilter): void;
  reset(): void;
}

const initial = {
  view: 'overview' as FolderView,
  levelFilter: 'all' as LevelFilter,
  query: '',
  sort: 'risk' as SortMode,
  selectedEmailId: null,
};

export const useViewStore = create<ViewState>()((set) => ({
  ...initial,
  setView: (view) => set({ view }),
  setLevelFilter: (levelFilter) => set({ levelFilter }),
  setQuery: (query) => set({ query }),
  setSort: (sort) => set({ sort }),
  selectEmail: (selectedEmailId) => set({ selectedEmailId }),
  showMessages: (filter = 'all') => set({ view: 'messages', levelFilter: filter, query: '' }),
  reset: () => set(initial),
}));
