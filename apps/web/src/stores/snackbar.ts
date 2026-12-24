import { create } from 'zustand';

export interface Snack {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** It went and its action was not used: out of time, closed, or replaced by another. */
  onGone?: () => void;
  durationMs: number;
}

/** A notice that stays up until whoever put it there takes it down. */
export interface StandingSnack {
  key: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** It has a × that takes it down. */
  closable?: boolean;
  /** Something is under way: Keep's spinner stands next to the words. */
  busy?: boolean;
  /** Not read aloud: it changes as one types, and its owner says it once. */
  quiet?: boolean;
  /** It belongs to the drawing editor's card, and stands in the corner of that. */
  inCard?: boolean;
}

/** Keep's timing (its script, 2026-12-22): ten seconds, and five for "Action undone". */
export const SHOWN_MS = 10_000;
export const BRIEFLY_MS = 5_000;

interface SnackbarState {
  current: Snack | null;
  standing: StandingSnack[];
  show: (snack: Omit<Snack, 'id' | 'durationMs'> & { durationMs?: number }) => void;
  dismiss: (id?: number) => void;
  /** Uses the action of the one that is up, which goes with it. */
  act: () => void;
  /** Takes down an ordinary message, as Keep does when a title is typed in. */
  clearPassing: () => void;
  /** Puts a standing notice up, rewrites it in place, or takes it down (`null`). */
  stand: (key: string, notice: Omit<StandingSnack, 'key'> | null) => void;
}

let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Keep shows one passing snackbar at a time, bottom-left; a new one replaces it. */
export const useSnackbarStore = create<SnackbarState>((set, get) => ({
  current: null,
  standing: [],
  show: (snack) => {
    const id = nextId++;
    const durationMs = snack.durationMs ?? SHOWN_MS;
    const replaced = get().current;
    clearTimeout(timer);
    set({ current: { ...snack, id, durationMs } });
    timer = setTimeout(() => get().dismiss(id), durationMs);
    replaced?.onGone?.();
  },
  dismiss: (id) => {
    const cur = get().current;
    if (!cur || (id !== undefined && cur.id !== id)) return;
    clearTimeout(timer);
    set({ current: null });
    cur.onGone?.();
  },
  act: () => {
    const cur = get().current;
    if (!cur?.onAction) return;
    clearTimeout(timer);
    set({ current: null });
    cur.onAction();
  },
  clearPassing: () => {
    const cur = get().current;
    // One that asked for longer (a reminder that is due) is not in the way.
    if (cur && cur.durationMs <= SHOWN_MS) get().dismiss(cur.id);
  },
  stand: (key, notice) => {
    const { standing } = get();
    const at = standing.findIndex((s) => s.key === key);
    if (at < 0) {
      if (notice) set({ standing: [...standing, { key, ...notice }] });
    } else if (notice) set({ standing: standing.with(at, { key, ...notice }) });
    else set({ standing: standing.toSpliced(at, 1) });
  },
}));
