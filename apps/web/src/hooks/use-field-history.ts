import { useCallback, useRef, useState } from 'react';
import {
  createHistory,
  type FieldHistory,
  type FieldSnapshot,
  recordStep,
  redoStep,
  undoStep,
} from '../lib/field-history.js';

/**
 * The editing session's title/items history (see `lib/field-history.ts`). The
 * buffer lives in a ref — it is read and written from event handlers, never
 * rendered — and only the two stack depths are state, because the toolbar
 * buttons have to grey out.
 *
 * `walk` is handed the note as it reads at that moment, so a collaborator's
 * edit that arrived between two steps lands on the opposite stack instead of
 * being quietly dropped.
 */
export function useFieldHistory(baseline: () => FieldSnapshot) {
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  // Lazy ref init, React's documented pattern — and the baseline has to be
  // taken HERE, on the first render: read it later (on the first edit, say)
  // and the state it captures is the edited one, which would leave the first
  // change of the session with nothing behind it to go back to.
  const ref = useRef<FieldHistory | null>(null);
  if (ref.current === null) ref.current = createHistory(baseline());
  const ensure = useCallback(
    (): FieldHistory => (ref.current ??= createHistory(baselineRef.current())),
    [],
  );
  const [depth, setDepth] = useState({ undo: 0, redo: 0 });

  const sync = useCallback(() => {
    const { past, future } = ensure();
    setDepth((prev) =>
      prev.undo === past.length && prev.redo === future.length
        ? prev
        : { undo: past.length, redo: future.length },
    );
  }, [ensure]);

  /**
   * The note has just become a list, or a text. Done here, it is a step like
   * any other, from the note as it was `before`; done on another device it is
   * not, and what was recorded against the shape the note had is of no use.
   */
  const converted = useCallback(
    (before: FieldSnapshot | null) => {
      const now = baselineRef.current();
      ref.current = before
        ? recordStep({ ...ensure(), present: before, group: null }, now, null, Date.now())
        : createHistory(now);
      sync();
    },
    [ensure, sync],
  );

  const record = useCallback(
    (next: FieldSnapshot, groupKey: string | null) => {
      ref.current = recordStep(ensure(), next, groupKey, Date.now());
      sync();
    },
    [ensure, sync],
  );

  const walk = useCallback(
    (dir: 'undo' | 'redo', live: FieldSnapshot): FieldSnapshot | null => {
      const next = dir === 'undo' ? undoStep(ensure(), live) : redoStep(ensure(), live);
      if (!next) return null;
      ref.current = next;
      sync();
      return next.present;
    },
    [ensure, sync],
  );

  /** Something was typed in the text: what had been undone is not to be redone (Keep has one history). */
  const typedInBody = useCallback(() => {
    if (!ref.current?.future.length) return;
    ref.current = { ...ref.current, future: [] };
    sync();
  }, [sync]);

  /** The step `walk` would take next. */
  const next = useCallback(
    (dir: 'undo' | 'redo') => (dir === 'undo' ? ensure().past : ensure().future).at(-1),
    [ensure],
  );

  return {
    record,
    converted,
    typedInBody,
    walk,
    next,
    canUndo: depth.undo > 0,
    canRedo: depth.redo > 0,
  };
}
