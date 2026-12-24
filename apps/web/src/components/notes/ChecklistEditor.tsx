import type { NoteItem, PatchItemInput, RichItem } from '@openkeep/shared';
import {
  deleteItemRange,
  itemFields,
  itemRunsText,
  joinItems,
  LIMITS,
  newId,
  positionsBetween,
  richItemOf,
  splitItem,
} from '@openkeep/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import addSvg from '../../assets/icons/add.svg?raw';
import chevronSvg from '../../assets/icons/chevron-right-18.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import type { LimitNotices } from '../../hooks/use-limit-notices.js';
import { useReorderFlip } from '../../hooks/use-reorder-flip.js';
import { useRowDrag } from '../../hooks/use-row-drag.js';
import type { CardLinks } from '../../lib/card-html.js';
import { refusedRows, saveNoteDraftItems } from '../../lib/drafts.js';
import type { HistoryItem } from '../../lib/field-history.js';
import { paintFieldLinks } from '../../lib/field-links.js';
import { itemSelection, itemTextLength, setItemSelection } from '../../lib/item-dom.js';
import { applyItemFormat, type ItemFormatState, itemFormatState } from '../../lib/item-format.js';
import { noteMutationKeys, writeNote } from '../../lib/note-mutation-defaults.js';
import { withAt } from '../../lib/reorder.js';
import { Icon } from '../Icon.js';
import { type ChecklistFind, ChecklistItem, type ItemActions } from './ChecklistItem.js';
import type { ChecklistRow, RowPatch } from './checklist-logic.js';
import {
  adoptedBy,
  applyPatches,
  byPosition,
  completedRows,
  displayGroups,
  indentUnder,
  levelUnder,
  nextSelectedKey,
  nudge,
  patchesTo,
  placeAfter,
  positionsAfterRow,
  rowBlock,
  selectableRows,
  unindent,
} from './checklist-logic.js';
import type { ItemFormat } from './RichItemField.js';

export interface ChecklistHandle {
  /** Sends the text still in its debounce, for a write that has to come after it. */
  flush: () => void;
  uncheckAll: () => void;
  deleteChecked: () => void;
  hasChecked: () => boolean;
  /** The rows as they read right now — one half of an undo step. */
  snapshot: () => HistoryItem[];
  /** Put the rows back the way a step remembers them (undo/redo). */
  restore: (items: readonly HistoryItem[]) => void;
  /** `n` / `p`: walk the non-typing item selection (1 = down, -1 = up). */
  selectItem: (delta: 1 | -1) => void;
  /** `Shift+N` / `Shift+P`: move the selected item one slot. */
  moveItem: (delta: 1 | -1) => void;
  /** New unchecked rows after the last one, as one undo step ("Grab image text"). False: they do not fit, and none came. */
  appendItems: (texts: readonly string[]) => boolean;
  /** Keep's format bar on the item that holds (or last held) the caret. */
  format: (command: ItemFormat) => void;
  /** Whether a row has had the caret, i.e. whether the format bar has something to act on. */
  hasActiveItem: () => boolean;
  /** The caret into the list: at the end of its last row, or in a first one when it has none. */
  startTyping: () => void;
  /** The caret at the very start of the list, where Enter in the title takes it. */
  enter: () => void;
  /** The caret into one row. */
  focusItem: (key: string, caret: number) => void;
  /** The completed items but the one that has the caret, in their order. */
  completed: () => ChecklistRow[];
  /** The item that has the caret turns out to be a completed one: it takes its words and its place. */
  takeCompleted: (key: string) => void;
}

export type { ItemFormatState } from '../../lib/item-format.js';

/** Rows → the shape an undo step remembers (no server ids: see field-history). */
function toHistoryItems(rows: readonly ChecklistRow[]): HistoryItem[] {
  return rows.map(({ id: _, ...item }) => item);
}

const rowOf = (item: NoteItem | HistoryItem): ChecklistRow => ({
  key: 'key' in item ? item.key : item.id,
  id: 'key' in item ? null : item.id,
  text: item.text,
  html: item.html,
  checked: item.checked,
  indent: item.indent,
  position: item.position,
});

const plainRuns = (text: string) => [{ text }];

interface ChecklistEditorProps {
  /** The note the rows are saved to; null while it is still being composed. */
  noteId: string | null;
  /** The note's rows, followed as they change; a draft's are read once. */
  items: readonly (NoteItem | HistoryItem)[];
  readOnly: boolean;
  /** Keep offline: read-only, with the boxes dimmed to 15% (MATRIX OFF-08). */
  offlineLocked?: boolean;
  moveCheckedToBottom: boolean;
  addItemsToBottom: boolean;
  /** The completed items are folded away; the card folds with the open note (Keep). */
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  handleRef?: React.Ref<ChecklistHandle>;
  find?: ChecklistFind;
  /**
   * A local edit just landed: the rows it produced, and the field it happened
   * in (null when the change is structural, which never coalesces).
   */
  onStep?: (items: HistoryItem[], groupKey: string | null) => void;
  /** The active item's formatting moved (caret, selection or a format command). */
  onFormatState?: (state: ItemFormatState | null) => void;
  /** Says what a list command did, as Keep does, in the live region at hand. */
  announce: (text: string) => void;
  /** Hears when an item, or the list, takes nothing more. */
  limits: Pick<LimitNotices, 'text' | 'items'>;
  /** The note's labels: a `#label` in an item is coloured as a link, like an address. */
  labels: CardLinks['labels'];
}

/**
 * The Keep checklist editor, in an open note and in the composer. Rows live in
 * LOCAL state while it is open (source of truth for typing); in a note, every
 * change is an item-level write of the outbox (DECISIONS #80), which shows it
 * on the board at once, sends the writes to one row in order, and keeps them
 * through an outage and a reload.
 */
export function ChecklistEditor({
  noteId,
  items,
  readOnly,
  offlineLocked = false,
  moveCheckedToBottom,
  addItemsToBottom,
  collapsed,
  onCollapse,
  handleRef,
  find,
  onStep,
  onFormatState,
  announce,
  limits,
  labels,
}: ChecklistEditorProps) {
  const { t } = useTranslation('editor');
  const queryClient = useQueryClient();
  const extras = useExtras();

  const [rows, setRows] = useState<ChecklistRow[]>(() => {
    // Those the server refused are only here as they were left.
    const owed = noteId === null ? [] : refusedRows(noteId);
    const keys = new Set(owed.map((r) => r.key));
    return [
      ...items.map(rowOf).filter((r) => !keys.has(r.key)),
      ...owed.map((r) => ({ ...r, html: r.html ?? '' })),
    ];
  });
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  /**
   * The "selected item" `n`/`p`/`Shift+N`/`Shift+P` operate on — a focus that
   * does NOT type: the row's own box holds it, not the text field inside it, so
   * the letters stay shortcuts instead of becoming text (see keyboard.ts).
   */
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selectedKeyRef = useRef(selectedKey);
  selectedKeyRef.current = selectedKey;
  const textTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const inputRefs = useRef(new Map<string, HTMLDivElement>());
  const addRef = useRef<HTMLButtonElement | null>(null);
  /** The row the format bar acts on, and its last selection (the bar takes focus). */
  const activeRef = useRef<{ key: string; start: number; end: number } | null>(null);
  const onFormatStateRef = useRef(onFormatState);
  onFormatStateRef.current = onFormatState;
  const announceRef = useRef(announce);
  announceRef.current = announce;
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  /** Where the caret goes once the rows are on screen ('add': the row that adds one). */
  const focusRequest = useRef<{ key: string; caret: number } | 'add' | null>(null);
  /** Rows with a PATCH in flight — the remote merge must not revert them. */
  const pendingPatch = useRef(new Map<string, number>());
  /** Set by a local edit, cleared once the draft mirror below has it. */
  const dirtiedRef = useRef(false);
  /**
   * Set by a local op just before it changes the rows, and consumed by the
   * effect that reports the step. Reporting from an effect rather than from
   * the op is what makes a step the rows React actually committed, and a
   * `setRows` nobody asked for (the remote merge, a restore, an id landing
   * from the server) leaves the marker unset and is not a step at all.
   */
  const pendingStepRef = useRef<{ key: string | null } | null>(null);
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;

  useEffect(() => {
    const step = pendingStepRef.current;
    pendingStepRef.current = null;
    if (!step) return;
    onStepRef.current?.(toHistoryItems(rows), step.key);
  }, [rows]);

  /**
   * A local edit: the rows it leaves, and the field it happened in (null: a
   * structural change). The ref leads the commit, so the next op of the same
   * event, or the sync timer, reads what this one wrote.
   */
  const commit = useCallback((next: ChecklistRow[], groupKey: string | null) => {
    dirtiedRef.current = true;
    pendingStepRef.current = { key: groupKey };
    rowsRef.current = next;
    setRows(next);
  }, []);

  const beginPatch = useCallback((key: string) => {
    pendingPatch.current.set(key, (pendingPatch.current.get(key) ?? 0) + 1);
  }, []);
  const endPatch = useCallback((key: string) => {
    const n = pendingPatch.current.get(key) ?? 0;
    if (n <= 1) pendingPatch.current.delete(key);
    else pendingPatch.current.set(key, n - 1);
  }, []);

  // ---------------------------------------------------------------- sync

  /**
   * One write of this list, through the outbox: it is on the board at once,
   * waits for the connection when there is none, and says so itself when the
   * server refuses it. A draft has nowhere to write yet.
   */
  const send = useCallback(
    <T,>(
      mutationKey: readonly string[],
      vars: (noteId: string) => unknown,
    ): Promise<T | undefined> =>
      noteId === null
        ? Promise.resolve(undefined)
        : writeNote<T>(queryClient, mutationKey, vars(noteId)).catch(() => undefined),
    [queryClient, noteId],
  );

  const patchServer = useCallback(
    (key: string, patch: PatchItemInput, touched: readonly string[] = [key]) => {
      for (const k of touched) beginPatch(k);
      void send(noteMutationKeys.patchItem, (id) => ({ noteId: id, itemId: key, patch })).then(
        () => {
          for (const k of touched) endPatch(k);
        },
      );
    },
    [send, beginPatch, endPatch],
  );

  /** A new row's key is its id, on the server too; `id` is set once it is there. */
  const createOnServer = useCallback(
    ({ key, ...item }: HistoryItem) => {
      void send<NoteItem>(noteMutationKeys.createItem, (id) => ({
        noteId: id,
        item: { id: key, ...item },
      })).then((created) => {
        if (!created) return;
        setRows((prev) => prev.map((r) => (r.key === key ? { ...r, id: created.id } : r)));
      });
    },
    [send],
  );

  const dropTextTimer = useCallback((key: string) => {
    clearTimeout(textTimers.current.get(key));
    textTimers.current.delete(key);
  }, []);

  const deleteOnServer = useCallback(
    (key: string) => {
      // A debounced text for a row that is going away would otherwise land
      // as a PATCH on an id the DELETE has already taken.
      dropTextTimer(key);
      void send(noteMutationKeys.deleteItem, (id) => ({ noteId: id, itemId: key }));
    },
    [send, dropTextTimer],
  );

  const scheduleTextSync = useCallback(
    (key: string) => {
      dropTextTimer(key);
      textTimers.current.set(
        key,
        setTimeout(() => {
          textTimers.current.delete(key);
          const row = rowsRef.current.find((r) => r.key === key);
          if (row) patchServer(key, { text: row.text, html: row.html });
        }, 400),
      );
    },
    [patchServer, dropTextTimer],
  );

  const flushTexts = useCallback(() => {
    for (const [key, timer] of textTimers.current) {
      clearTimeout(timer);
      const row = rowsRef.current.find((r) => r.key === key);
      if (row) patchServer(key, { text: row.text, html: row.html });
    }
    textTimers.current.clear();
  }, [patchServer]);

  // Text still in its debounce goes out when the note closes, and when the page
  // does: the outbox is what a reload keeps.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushTexts();
    };
    window.addEventListener('pagehide', flushTexts);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushTexts);
      document.removeEventListener('visibilitychange', onVisibility);
      flushTexts();
    };
  }, [flushTexts]);

  // Mirror local rows to the draft store after any local edit: what a crash
  // inside the debounce, or a write the server refused, leaves for the next
  // boot. The outbox drops it once the list's writes have landed.
  useEffect(() => {
    if (!dirtiedRef.current || readOnly) return;
    dirtiedRef.current = false;
    if (noteId !== null) saveNoteDraftItems(noteId, rows);
  }, [rows, noteId, readOnly]);

  // ---------------------------------------------------------------- ops

  /** Sends some patches, in their order, and gives the rows they leave. */
  const sendPatches = useCallback(
    (from: ChecklistRow[], patches: readonly RowPatch[]): ChecklistRow[] =>
      patches.reduce((now, patch) => {
        const next = applyPatches(now, [patch]);
        const { key, ...fields } = patch;
        // Rows ticked along with this one are pending too until the answer is
        // in, so the remote merge can't briefly revert them.
        const touched = next.filter((r, i) => r !== now[i]).map((r) => r.key);
        if (fields.text !== undefined) dropTextTimer(key);
        patchServer(key, fields, touched);
        return next;
      }, from),
    [patchServer, dropTextTimer],
  );

  /** A structural edit made of patches; `said` is what a screen reader hears of it. */
  const change = useCallback(
    (patches: readonly RowPatch[], said: string) => {
      if (patches.length === 0) return;
      commit(sendPatches(rowsRef.current, patches), null);
      announceRef.current(said);
    },
    [commit, sendPatches],
  );

  const createRows = useCallback(
    (added: readonly HistoryItem[]) => {
      for (const item of added) createOnServer(item);
      return added.map(rowOf);
    },
    [createOnServer],
  );

  const addRow = useCallback(
    (afterKey: string | null) => {
      if (rowsRef.current.length >= LIMITS.itemsPerNoteMax) return;
      const [position] = positionsAfterRow(rowsRef.current, afterKey);
      const key = newId();
      const item = { key, text: '', html: '', checked: false, indent: 0 as const };
      const added = createRows([{ ...item, position: position! }]);
      commit([...rowsRef.current, ...added], null);
      focusRequest.current = { key, caret: 0 };
      announceRef.current(t('itemAdded'));
    },
    [commit, createRows, t],
  );

  const changeText = useCallback(
    (key: string, text: string, html: string, groupKey: string | null = `item:${key}`) => {
      commit(
        rowsRef.current.map((r) => (r.key === key ? { ...r, text, html } : r)),
        groupKey,
      );
      scheduleTextSync(key);
    },
    [commit, scheduleTextSync],
  );

  /** The rows on screen beside this one: the open ones, or the completed ones. */
  const groupOf = useCallback(
    (key: string) => {
      const groups = displayGroups(rowsRef.current, moveCheckedToBottom);
      return groups.checked.some((r) => r.key === key) ? groups.checked : groups.unchecked;
    },
    [moveCheckedToBottom],
  );

  /** The × of a row: its sub-items go with it, and the caret to the row after it (Keep). */
  const removeRow = useCallback(
    (key: string) => {
      const gone = new Set(rowBlock(rowsRef.current, key).map((r) => r.key));
      if (gone.size === 0) return;
      const group = groupOf(key);
      const at = group.findIndex((r) => r.key === key);
      const next =
        group.slice(at).find((r) => !gone.has(r.key)) ??
        group.slice(0, at).findLast((r) => !gone.has(r.key));
      focusRequest.current = next ? { key: next.key, caret: next.text.length } : 'add';
      if (activeRef.current && gone.has(activeRef.current.key)) activeRef.current = null;
      commit(
        rowsRef.current.filter((r) => !gone.has(r.key)),
        null,
      );
      for (const k of gone) deleteOnServer(k);
      announceRef.current(t('itemDeleted'));
    },
    [commit, deleteOnServer, groupOf, t],
  );

  /**
   * Enter inside an item, and a paste of several lines: what is before the
   * caret stays, each line that follows is a new row, and what is after the
   * caret ends the last one. Both halves keep their marks, and Enter at the
   * end of a heading starts a Normal item. Under a row with sub-items, the new
   * ones are the first of them (Keep).
   */
  const breakRow = useCallback(
    (key: string, start: number, end: number, lines: readonly string[] = ['', '']) => {
      const before = rowsRef.current;
      const row = before.find((r) => r.key === key);
      if (!row) return;
      // A full list takes no more rows, and a paste as many of its lines as fit (Keep).
      const fitting = lines.slice(0, Math.max(0, LIMITS.itemsPerNoteMax - before.length) + 1);
      if (fitting.length === 1 && lines[0] === '') return;
      const [head, tail] = splitItem(
        deleteItemRange(richItemOf(row), start, end),
        Math.min(start, end),
      );
      const last = fitting.length - 1;
      let caret = 0;
      const texts = fitting.map((line, i): RichItem => {
        const before = i === 0 ? head.runs : [];
        const after = i === last ? tail.runs : [];
        const room = LIMITS.itemTextMax - itemRunsText([...before, ...after]).length;
        const words = line.slice(0, Math.max(0, room));
        caret = itemRunsText(before).length + words.length;
        return {
          block: i === 0 ? head.block : i === last ? tail.block : 'p',
          runs: [...before, ...plainRuns(words), ...after],
        };
      });
      const [kept, ...rest] = texts.map(itemFields);
      const positions = positionsAfterRow(before, key, rest.length);
      const indent = levelUnder(before, key);
      const added = createRows(
        rest.map((fields, i) => ({
          key: newId(),
          ...fields,
          checked: row.checked,
          indent,
          position: positions[i]!,
        })),
      );
      commit([...before.map((r) => (r.key === key ? { ...r, ...kept } : r)), ...added], null);
      scheduleTextSync(key);
      focusRequest.current = { key: added.at(-1)?.key ?? key, caret };
      announceRef.current(t(lines.length > 2 || lines.join('') ? 'itemsPasted' : 'itemSplit'));
    },
    [commit, createRows, scheduleTextSync, t],
  );

  /** A row goes away into another, which reads `fields` from then on and keeps its sub-items. */
  const foldRow = useCallback(
    (key: string, intoKey: string, fields: Pick<HistoryItem, 'text' | 'html'>, caret: number) => {
      const moved = sendPatches(rowsRef.current, adoptedBy(rowsRef.current, key, intoKey));
      commit(
        moved
          .filter((r) => r.key !== key)
          .map((r) => (r.key === intoKey ? { ...r, ...fields } : r)),
        null,
      );
      scheduleTextSync(intoKey);
      deleteOnServer(key);
      focusRequest.current = { key: intoKey, caret };
    },
    [commit, sendPatches, scheduleTextSync, deleteOnServer],
  );

  /** The first row on screen has nothing to join, and stays, even empty (Keep). */
  const mergeUp = useCallback(
    (key: string) => {
      const group = groupOf(key);
      const at = group.findIndex((r) => r.key === key);
      const row = group[at];
      const into = group[at - 1];
      if (!row || !into || into.text.length + row.text.length > LIMITS.itemTextMax) return;
      const joined = itemFields(joinItems(richItemOf(into), richItemOf(row)));
      foldRow(key, into.key, joined, into.text.length);
      announceRef.current(t('itemsMerged'));
    },
    [foldRow, groupOf, t],
  );

  const completedNow = useCallback(
    () =>
      rowsRef.current.filter((r) => r.checked && r.key !== activeRef.current?.key).sort(byPosition),
    [],
  );

  /** Keep takes the completed item's words with a space after them, ready for more. */
  const takeCompleted = useCallback(
    (key: string) => {
      const into = rowsRef.current.find((r) => r.key === activeRef.current?.key);
      const taken = completedNow().find((r) => r.key === key);
      if (!into || !taken) return;
      const { runs } = richItemOf(taken);
      const ends = taken.text.endsWith(' ') || taken.text.length >= LIMITS.itemTextMax;
      const words = ends ? runs : [...runs, ...plainRuns(' ')];
      const fields = itemFields({ block: richItemOf(into).block, runs: words });
      foldRow(key, into.key, fields, fields.text.length);
    },
    [completedNow, foldRow],
  );

  // ------------------------------------------------------------- selection

  /** The rows on screen right now, in screen order — what `n`/`p` walk. */
  const selectableNow = useCallback(
    () => selectableRows(displayGroups(rowsRef.current, moveCheckedToBottom), collapsed),
    [moveCheckedToBottom, collapsed],
  );

  const selectItem = useCallback(
    (delta: 1 | -1) => {
      const selectable = selectableNow();
      setSelectedKey((current) => nextSelectedKey(selectable, current, delta));
    },
    [selectableNow],
  );

  /** A row moves inside the group it is displayed in, never across the completed divider. */
  const moveRow = useCallback(
    (key: string | null, delta: 1 | -1) => {
      if (readOnly || !key) return;
      change(nudge(rowsRef.current, groupOf(key), key, delta), t('itemMoved'));
    },
    [readOnly, change, groupOf, t],
  );
  const moveItem = useCallback(
    (delta: 1 | -1) => moveRow(selectedKeyRef.current, delta),
    [moveRow],
  );

  const indentRow = useCallback(
    (key: string, delta: 1 | -1) => {
      if (delta === 1) {
        change(indentUnder(rowsRef.current, groupOf(key), key), t('itemIndented'));
      } else change(unindent(rowsRef.current, key), t('itemUnindented'));
    },
    [change, groupOf, t],
  );

  /** The caret to the row above or below on screen: at its near end, or always at its end. */
  const focusRelative = useCallback(
    (key: string, delta: 1 | -1, nearEnd: boolean) => {
      const onScreen = selectableNow();
      const target = onScreen[onScreen.findIndex((r) => r.key === key) + delta];
      const el = target && inputRefs.current.get(target.key);
      if (!el) return;
      el.focus();
      setItemSelection(el, nearEnd && delta === 1 ? 0 : itemTextLength(el));
    },
    [selectableNow],
  );

  /** The caret into a row, once it is on screen. */
  const focusItem = useCallback((key: string, caret: number) => {
    focusRequest.current = { key, caret };
    setRows((prev) => [...prev]);
  }, []);

  /** Enter on a selected row: hand the keystrokes back to its text field. */
  const editSelected = useCallback((key: string) => {
    const row = rowsRef.current.find((r) => r.key === key);
    if (!row) return;
    focusRequest.current = { key, caret: row.text.length };
    setSelectedKey(null);
  }, []);

  /**
   * Put the rows back the way an undo/redo step remembers them. A row the
   * step brings back is created again under the key later steps already point
   * at; everything else is the smallest patch that makes the row read like the
   * snapshot.
   */
  const restore = useCallback(
    (snapshot: readonly HistoryItem[]) => {
      dirtiedRef.current = true;
      const known = new Map(rowsRef.current.map((r) => [r.key, r]));
      const wanted = new Set(snapshot.map((s) => s.key));
      for (const key of known.keys()) if (!wanted.has(key)) deleteOnServer(key);
      const missing = snapshot.filter((s) => !known.has(s.key));
      const back = new Map(createRows(missing).map((r) => [r.key, r]));
      const rows = snapshot.map((s) => known.get(s.key) ?? back.get(s.key)!);
      const next = sendPatches(rows, patchesTo(rows, snapshot));
      rowsRef.current = next;
      setRows(next);
    },
    [sendPatches, createRows, deleteOnServer],
  );

  // -------------------------------------------------------------- format

  /** A selection to put back once a format command's rows are on screen. */
  const selectionRequest = useRef<{ key: string; start: number; end: number } | null>(null);

  /** The last state reported, so the editor re-renders only when the bar would change. */
  const reportedRef = useRef<string | null>(null);
  /** The active item's formatting, for the bar's pressed buttons. */
  const reportFormat = useCallback(() => {
    const report = onFormatStateRef.current;
    if (!report) return;
    const active = activeRef.current;
    const row = active && rowsRef.current.find((r) => r.key === active.key);
    const state =
      active && row
        ? itemFormatState(row, active.start, active.end, inputRefs.current.get(row.key))
        : null;
    const key = JSON.stringify(state);
    if (key === reportedRef.current) return;
    reportedRef.current = key;
    report(state);
  }, []);

  /** The row that has the caret becomes the one the format bar acts on. */
  const trackSelection = useCallback(
    (key: string) => {
      const el = inputRefs.current.get(key);
      const selection = el ? itemSelection(el) : null;
      if (selection) activeRef.current = { key, ...selection };
      else if (activeRef.current?.key !== key) activeRef.current = { key, start: 0, end: 0 };
      const row = rowsRef.current.find((r) => r.key === key);
      limits.text((row?.text.length ?? 0) >= LIMITS.itemTextMax);
      reportFormat();
    },
    [reportFormat, limits],
  );

  /**
   * Keep's list-item formatting: marks on the selection, a block format for
   * the whole item, "Clear formatting" — from the "A" bar or the shortcuts.
   * The field may have lost the focus to the bar's button, so the selection
   * it had is remembered and put back.
   */
  const formatActive = useCallback(
    (command: ItemFormat) => {
      if (readOnly) return;
      const active = activeRef.current;
      const row = active && rowsRef.current.find((r) => r.key === active.key);
      if (!active || !row) return;
      const el = inputRefs.current.get(row.key);
      const live = el && document.activeElement === el ? itemSelection(el) : null;
      const start = live?.start ?? active.start;
      const end = live?.end ?? active.end;
      activeRef.current = { key: row.key, start, end };
      const fields = applyItemFormat(row, command, start, end, el);
      if (fields === null) {
        reportFormat();
        return;
      }
      selectionRequest.current = { key: row.key, start, end };
      if (fields.html !== row.html) changeText(row.key, fields.text, fields.html, null);
      else setRows((prev) => [...prev]);
      reportFormat();
    },
    [readOnly, changeText, reportFormat],
  );

  useLayoutEffect(() => {
    const req = selectionRequest.current;
    if (!req) return;
    const el = inputRefs.current.get(req.key);
    if (!el) return;
    selectionRequest.current = null;
    el.focus();
    setItemSelection(el, req.start, req.end);
  });

  useImperativeHandle(
    handleRef,
    () => ({
      flush: flushTexts,
      hasChecked: () => rowsRef.current.some((r) => r.checked),
      snapshot: () => toHistoryItems(rowsRef.current),
      restore,
      selectItem,
      moveItem,
      focusItem,
      completed: completedNow,
      takeCompleted,
      appendItems: (texts) => {
        if (
          rowsRef.current.length + texts.length > LIMITS.itemsPerNoteMax ||
          texts.some((text) => text.length > LIMITS.itemTextMax)
        )
          return false;
        const last = [...rowsRef.current].sort(byPosition).at(-1)?.position ?? null;
        const positions = positionsBetween(last, null, texts.length);
        const added = createRows(
          texts.map((text, i) => ({
            key: newId(),
            text,
            html: '',
            checked: false,
            indent: 0,
            position: positions[i]!,
          })),
        );
        commit([...rowsRef.current, ...added], null);
        return true;
      },
      format: (command) => formatActive(command),
      hasActiveItem: () => activeRef.current !== null,
      startTyping: () => {
        if (readOnly) return;
        const last = [...rowsRef.current].sort(byPosition).at(-1);
        if (last) focusItem(last.key, last.text.length);
        else addRow(null);
      },
      enter: () => {
        if (readOnly) return;
        const first = selectableNow()[0];
        if (first) focusItem(first.key, 0);
        else addRow(null);
      },
      uncheckAll: () => {
        commit(
          rowsRef.current.map((r) => ({ ...r, checked: false })),
          null,
        );
        void send(noteMutationKeys.uncheckAll, (id) => id);
        announceRef.current(t('allItemsUnchecked'));
      },
      deleteChecked: () => {
        commit(
          rowsRef.current.filter((r) => !r.checked),
          null,
        );
        void send(noteMutationKeys.deleteChecked, (id) => id);
        announceRef.current(t('checkedItemsDeleted'));
      },
    }),
    [
      send,
      flushTexts,
      restore,
      selectItem,
      moveItem,
      focusItem,
      completedNow,
      takeCompleted,
      formatActive,
      readOnly,
      addRow,
      createRows,
      commit,
      selectableNow,
      t,
    ],
  );

  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => paintFieldLinks(listRef.current!, labels), [labels]);

  // ---------------------------------------------------------------- dnd

  const groups = useMemo(
    () => displayGroups(rows, moveCheckedToBottom),
    [rows, moveCheckedToBottom],
  );
  const completed = useMemo(
    () => (moveCheckedToBottom ? completedRows(rows) : []),
    [rows, moveCheckedToBottom],
  );

  /** The rows that stay put while one is dragged: its sub-items go with it, out of sight. */
  const othersOf = (key: string) => {
    const lifted = new Set(rowBlock(rows, key).map((r) => r.key));
    return groups.unchecked.filter((r) => !lifted.has(r.key));
  };

  const { drag, boxProps, handleProps } = useRowDrag({
    rowRefs,
    othersOf,
    canIndent: (key) => groups.unchecked.findIndex((r) => r.key === key) > 0,
    onDrop: (dropped) => {
      const { key } = dropped;
      const row = rows.find((r) => r.key === key);
      if (dropped.mode === 'indent') {
        if (row && row.indent !== dropped.indent) indentRow(key, dropped.indent === 1 ? 1 : -1);
        return;
      }
      const above = othersOf(key)[dropped.slot - 1]?.key ?? null;
      const was = groups.unchecked[groups.unchecked.findIndex((r) => r.key === key) - 1]?.key;
      if (above !== (was ?? null)) change(placeAfter(rows, key, above), t('itemMoved'));
    },
  });
  const dragKey = drag?.key ?? null;

  /**
   * The rows on screen and, mid-drag, the gap the lifted one is over. That one
   * is out of the flow (`data-lifted`), so its place among the others is only
   * where it would go back to.
   */
  const shown = useMemo((): (ChecklistRow | null)[] => {
    const lifted = drag?.mode === 'order' ? groups.unchecked.find((r) => r.key === drag.key) : null;
    if (!lifted || drag?.mode !== 'order') return groups.unchecked;
    const under = new Set(rowBlock(rows, lifted.key).map((r) => r.key));
    const others = groups.unchecked.filter((r) => !under.has(r.key));
    return withAt<ChecklistRow | null>(withAt(others, drag.slot, lifted), drag.slot + 1, null);
  }, [rows, groups.unchecked, drag]);
  const settled = useMemo(
    () => shown.filter((r): r is ChecklistRow => r !== null && r.key !== dragKey),
    [shown, dragKey],
  );
  useReorderFlip(rowRefs, settled, drag?.mode === 'order' ? drag.slot : null);

  // ------------------------------------------------------------ remote merge
  // Collaborator edits land in the ['notes'] cache (WS deltas); fold them into
  // the open editor's rows, field-level LWW: anything locally dirty (pending
  // text debounce, in-flight PATCH, focused input, active drag) wins, and so
  // does what the server refused. A draft has no other side.
  useEffect(() => {
    if (noteId === null) return;
    const remote = items.map(rowOf);
    const owed = new Map(refusedRows(noteId).map((r) => [r.key, r.id]));
    setRows((prev) => {
      const byId = new Map(prev.filter((r) => r.id).map((r) => [r.id, r]));
      const localKeys = new Set(prev.map((r) => r.key));
      const remoteIds = new Set(remote.map((r) => r.id));
      let changed = false;

      const unmade = (r: ChecklistRow) => r.id === null || owed.get(r.key) === null;
      let next = prev.filter(
        (r) => unmade(r) || remoteIds.has(r.id) || pendingPatch.current.has(r.key),
      );
      if (next.length < prev.length) changed = true;

      const additions: ChecklistRow[] = [];
      for (const item of remote) {
        const row = byId.get(item.id);
        if (!row) {
          if (!localKeys.has(item.key)) additions.push(item);
          continue;
        }
        if (pendingPatch.current.has(row.key) || textTimers.current.has(row.key)) continue;
        if (owed.has(row.key)) continue;
        const textLocked = document.activeElement === inputRefs.current.get(row.key);
        const text = textLocked ? row.text : item.text;
        const html = textLocked ? row.html : item.html;
        const position = dragKey === row.key ? row.position : item.position;
        if (
          text !== row.text ||
          html !== row.html ||
          item.checked !== row.checked ||
          item.indent !== row.indent ||
          position !== row.position
        ) {
          next = next.map((r) =>
            r.key === row.key
              ? { ...r, text, html, checked: item.checked, indent: item.indent, position }
              : r,
          );
          changed = true;
        }
      }
      if (additions.length > 0) {
        next = [...next, ...additions];
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [noteId, items, dragKey]);

  // ---------------------------------------------------------------- focus

  useLayoutEffect(() => {
    const req = focusRequest.current;
    if (!req) return;
    if (req === 'add') {
      focusRequest.current = null;
      addRef.current?.focus();
      return;
    }
    const el = inputRefs.current.get(req.key);
    if (el) {
      focusRequest.current = null;
      el.focus();
      setItemSelection(el, req.caret);
    }
  });

  // The selection IS a DOM focus — that is what keeps the next keystroke away
  // from any text field, and what scrolls a row far down the list into view.
  useLayoutEffect(() => {
    if (selectedKey === null) return;
    rowRefs.current.get(selectedKey)?.focus();
  }, [selectedKey]);

  // A row that goes away (deleted here, or by a collaborator) takes the
  // selection with it rather than leaving `n` pointing at nothing.
  useEffect(() => {
    if (selectedKey !== null && !rows.some((r) => r.key === selectedKey)) setSelectedKey(null);
  }, [rows, selectedKey]);

  const checkedCount = rows.filter((r) => r.checked).length;
  const full = rows.length >= LIMITS.itemsPerNoteMax;
  const ticked = checkedCount > 0;
  useEffect(() => {
    if (!readOnly) limits.items(rows.length, ticked);
  }, [limits, readOnly, rows.length, ticked]);
  // A list that goes away (its checkboxes hidden) is not full any more.
  useEffect(
    () => () => {
      limits.items(0, false);
      limits.text(false);
    },
    [limits],
  );

  const actions: ItemActions = {
    onText: (key, text, html) => {
      changeText(key, text, html);
      limits.text(text.length >= LIMITS.itemTextMax);
    },
    onFormat: (key, command) => {
      trackSelection(key);
      formatActive(command);
    },
    onActivate: trackSelection,
    onCheck: (key, checked) => change([{ key, checked }], t('itemToggled')),
    onIndent: indentRow,
    onRemove: removeRow,
    onBreak: breakRow,
    onMergeUp: mergeUp,
    onLeave: (key, delta) => focusRelative(key, delta, true),
    onFocusRelative: (key, delta) => focusRelative(key, delta, false),
    onMove: moveRow,
    onEdit: editSelected,
    onDeselect: (key) => setSelectedKey((current) => (current === key ? null : current)),
  };
  const rowProps = {
    readOnly,
    offlineLocked,
    inputRefs,
    rowRefs,
    extras,
    /**
     * Escape inside an item's text field: step out of the field onto the item
     * itself. Without it the selection would be unreachable from where people
     * actually are — the editor opens with a field focused, and every bare
     * letter belongs to that field.
     */
    onSelect: setSelectedKey,
    find,
    actions,
  };

  const addPlaceholder = (
    // Keep's "+ Item da lista" row: 38px, the glyph under the checkboxes and
    // the hint in Google Sans 15, the whole row at 71%.
    <button
      ref={addRef}
      type="button"
      aria-label={t('addListItem')}
      className="-outline-offset-2 relative flex h-[38px] w-full flex-none items-start rounded-[4px] p-[5px] text-left text-on-surface opacity-(--note-fade) outline-(--k-focus-frame) hover:opacity-87 focus-visible:opacity-87 focus-visible:outline-2"
      onClick={() => {
        const last = [...rowsRef.current].sort(byPosition).at(-1);
        addRow(addItemsToBottom ? (last?.key ?? null) : null);
      }}
    >
      <span className="absolute top-[10px] left-6 flex h-[18px] w-[18px] text-(--k-glyph)">
        <Icon svg={addSvg} size={18} />
      </span>
      <span className="pt-[5px] pl-[53px] font-display text-[15px] leading-[normal]">
        {t('listItemPlaceholder')}
      </span>
    </button>
  );

  return (
    <div ref={listRef} className="flex flex-col">
      {!readOnly && !full && !addItemsToBottom && addPlaceholder}
      <div {...boxProps} className="relative flex flex-col">
        {shown.map((row) =>
          row === null ? (
            <div
              key="gap"
              aria-hidden
              className="flex-none bg-(--k-row-gap)"
              style={{ height: drag?.mode === 'order' ? drag.height : 0 }}
            />
          ) : (
            <ChecklistItem
              key={row.key}
              {...rowProps}
              row={row}
              indent={drag?.mode === 'indent' && drag.key === row.key ? drag.indent : row.indent}
              handleProps={readOnly ? undefined : handleProps(row.key)}
              selected={selectedKey === row.key}
            />
          ),
        )}
      </div>
      {!readOnly && !full && addItemsToBottom && addPlaceholder}

      {checkedCount > 0 && moveCheckedToBottom && (
        <div>
          {/* Keep's rule: 570px, 14px in, 5px under the add row; the header
              takes a 24px band before the ticked rows. */}
          <div className="mx-[14px] mt-[5px] mb-[14px] border-(--k-list-rule) border-b" />
          <div className="h-6">
            <button
              type="button"
              className="-outline-offset-2 group/done ml-[15px] flex h-[18px] items-center rounded-[4px] font-display text-(--k-list-done-text) text-[15px] leading-[normal] outline-(--k-focus-frame) hover:text-on-surface focus-visible:outline-2"
              aria-expanded={!collapsed}
              onClick={() => onCollapse(!collapsed)}
            >
              <Icon
                svg={chevronSvg}
                size={18}
                className={`mr-[10px] text-(--k-glyph) opacity-54 group-hover/done:opacity-87 ${collapsed ? '-rotate-90' : 'rotate-90'}`}
              />
              {t('completedItems', { count: checkedCount })}
            </button>
          </div>
          {/* A find hit down here beats the collapse: hiding the match the
              counter is pointing at would read as a broken search. */}
          {(!collapsed || groups.checked.some((r) => r.id !== null && find?.hits.has(r.id))) &&
            completed.map(({ row, ghost }) => (
              <ChecklistItem
                key={ghost ? `over:${row.key}` : row.key}
                {...rowProps}
                row={row}
                indent={row.indent}
                ghost={ghost}
                selected={!ghost && selectedKey === row.key}
              />
            ))}
        </div>
      )}
    </div>
  );
}
