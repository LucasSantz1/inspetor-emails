/**
 * Preferências de tela de cada pessoa (PLT-02 e PRD-01): leitura ao lado ou embaixo, tamanho
 * da lista e conversas agrupadas. Ficam neste navegador (cada pessoa usa o seu).
 */
import { create } from 'zustand';

export type ReaderPosition = 'right' | 'bottom';

export const LAYOUT_KEY = 'inspetor:tela';

export const LIST_WIDTH = { min: 280, max: 720, default: 380 } as const;
export const LIST_HEIGHT = { min: 20, max: 80, default: 42 } as const;

interface Persisted {
  readerPosition: ReaderPosition;
  /** Largura da lista quando a leitura fica ao lado (px). */
  listWidth: number;
  /** Altura da lista quando a leitura fica embaixo (% da área). */
  listHeight: number;
  /** Mensagens agrupadas em conversas. */
  grouped: boolean;
}

interface LayoutState extends Persisted {
  setReaderPosition(p: ReaderPosition): void;
  setListWidth(px: number): void;
  setListHeight(pct: number): void;
  setGrouped(grouped: boolean): void;
  resetSizes(): void;
}

const DEFAULTS: Persisted = {
  readerPosition: 'right',
  listWidth: LIST_WIDTH.default,
  listHeight: LIST_HEIGHT.default,
  grouped: true,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

function load(): Persisted {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? 'null') as Partial<Persisted> | null;
    if (!raw || typeof raw !== 'object') return DEFAULTS;
    return {
      readerPosition: raw.readerPosition === 'bottom' ? 'bottom' : 'right',
      listWidth: clamp(Number(raw.listWidth) || DEFAULTS.listWidth, LIST_WIDTH.min, LIST_WIDTH.max),
      listHeight: clamp(Number(raw.listHeight) || DEFAULTS.listHeight, LIST_HEIGHT.min, LIST_HEIGHT.max),
      grouped: typeof raw.grouped === 'boolean' ? raw.grouped : DEFAULTS.grouped,
    };
  } catch {
    return DEFAULTS;
  }
}

function save(state: Persisted) {
  try {
    const { readerPosition, listWidth, listHeight, grouped } = state;
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ readerPosition, listWidth, listHeight, grouped }));
  } catch {
    /* armazenamento indisponível: vale só nesta sessão */
  }
}

export const useLayoutStore = create<LayoutState>()((set, get) => {
  const update = (patch: Partial<Persisted>) => {
    set(patch);
    save(get());
  };
  return {
    ...load(),
    setReaderPosition: (readerPosition) => update({ readerPosition }),
    setListWidth: (px) => update({ listWidth: clamp(px, LIST_WIDTH.min, LIST_WIDTH.max) }),
    setListHeight: (pct) => update({ listHeight: clamp(pct, LIST_HEIGHT.min, LIST_HEIGHT.max) }),
    setGrouped: (grouped) => update({ grouped }),
    resetSizes: () => update({ listWidth: LIST_WIDTH.default, listHeight: LIST_HEIGHT.default }),
  };
});

/** Para testes: relê o que está salvo. */
export function reloadLayoutFromStorage() {
  useLayoutStore.setState(load());
}
