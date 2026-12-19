/**
 * The composer's own undo/redo (COMP-03), for what TipTap's history cannot
 * see: switching the draft between a note and a list, and editing the list's
 * rows. Keep's Undo is live the moment "New list" is clicked, and takes the
 * composer back to "Take a note…"; Redo brings the list back.
 *
 * Same shape as the editor's field history (`field-history.ts`): whole
 * snapshots, not inverse operations, and typing in one row within half a
 * second is one step.
 */

/** One row of the composer's list as a step remembers it. */
export interface ComposerRow {
  key: string;
  text: string;
  /** The item's rich form (COMP-02); `''` when it is plain. */
  html: string;
}

export interface ComposerSnapshot {
  mode: 'text' | 'list';
  /** A text and a checklist in one draft (R13, an OpenKeep extra). */
  mixed: boolean;
  rows: readonly ComposerRow[];
  /** The body as it read when the step was taken (restored on a mode switch). */
  bodyHtml: string;
}

export interface ComposerHistory {
  readonly past: readonly ComposerSnapshot[];
  readonly future: readonly ComposerSnapshot[];
  readonly present: ComposerSnapshot;
  readonly group: { key: string; at: number } | null;
}

export const COMPOSER_HISTORY_LIMIT = 100;
export const COMPOSER_GROUP_MS = 500;

export const EMPTY_COMPOSER: ComposerSnapshot = {
  mode: 'text',
  mixed: false,
  rows: [],
  bodyHtml: '',
};

export function createComposerHistory(present: ComposerSnapshot = EMPTY_COMPOSER): ComposerHistory {
  return { past: [], future: [], present, group: null };
}

function sameRows(a: readonly ComposerRow[], b: readonly ComposerRow[]): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      return y !== undefined && x.key === y.key && x.text === y.text && x.html === y.html;
    })
  );
}

/** The body is not compared: its typing is TipTap's to undo. */
export function sameComposerSnapshot(a: ComposerSnapshot, b: ComposerSnapshot): boolean {
  return a.mode === b.mode && a.mixed === b.mixed && sameRows(a.rows, b.rows);
}

export function recordComposerStep(
  history: ComposerHistory,
  next: ComposerSnapshot,
  groupKey: string | null,
  now: number,
): ComposerHistory {
  if (sameComposerSnapshot(history.present, next)) return { ...history, present: next };
  const group = groupKey === null ? null : { key: groupKey, at: now };
  if (
    groupKey !== null &&
    history.group?.key === groupKey &&
    now - history.group.at < COMPOSER_GROUP_MS
  ) {
    return { ...history, present: next, future: [], group };
  }
  const past = [...history.past, history.present];
  return {
    past: past.length > COMPOSER_HISTORY_LIMIT ? past.slice(-COMPOSER_HISTORY_LIMIT) : past,
    future: [],
    present: next,
    group,
  };
}

/** `live` is the draft as it reads now, which the opposite stack keeps. */
export function undoComposer(
  history: ComposerHistory,
  live: ComposerSnapshot,
): ComposerHistory | null {
  const present = history.past.at(-1);
  if (present === undefined) return null;
  return {
    past: history.past.slice(0, -1),
    future: [...history.future, live],
    present,
    group: null,
  };
}

export function redoComposer(
  history: ComposerHistory,
  live: ComposerSnapshot,
): ComposerHistory | null {
  const present = history.future.at(-1);
  if (present === undefined) return null;
  return {
    past: [...history.past, live],
    future: history.future.slice(0, -1),
    present,
    group: null,
  };
}

/** Typing in the body after an undo makes the undone list unreachable, as in any editor. */
export function dropComposerFuture(history: ComposerHistory): ComposerHistory {
  return history.future.length === 0 ? history : { ...history, future: [] };
}
