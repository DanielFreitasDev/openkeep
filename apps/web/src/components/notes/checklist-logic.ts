import type { NoteItem } from '@openkeep/shared';
import { positionsBetween, tickedAlong } from '@openkeep/shared';

/** Local checklist row: `id` is null until the server confirms creation. */
export interface ChecklistRow {
  key: string;
  id: string | null;
  text: string;
  /** The item's rich form (COMP-02); `''` when it is plain Normal text. */
  html: string;
  checked: boolean;
  indent: 0 | 1;
  position: string;
}

/** A change to one row: what is written of it, on screen and to the server. */
export interface RowPatch extends Partial<Omit<ChecklistRow, 'key' | 'id'>> {
  key: string;
}

type Placed = Pick<ChecklistRow, 'key' | 'position'>;

/** A saved list's items as rows. */
export const rowsOfItems = (items: readonly NoteItem[]): ChecklistRow[] =>
  items.map((item) => ({ ...item, key: item.id }));

export const byPosition = (a: Placed, b: Placed) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.key < b.key ? -1 : 1;

/** The rows in the list's order, whatever order they come in. */
const inOrder = <T extends Placed>(rows: readonly T[]) => [...rows].sort(byPosition);

/** The rows after some patches, made in their order. A tick takes others along (`applyCheck`). */
export function applyPatches(
  rows: readonly ChecklistRow[],
  patches: readonly RowPatch[],
): ChecklistRow[] {
  return patches.reduce<ChecklistRow[]>(
    (now, { key, checked, ...fields }) => {
      const next = now.map((r) => (r.key === key ? { ...r, ...fields } : r));
      return checked === undefined ? next : applyCheck(next, key, checked);
    },
    [...rows],
  );
}

/**
 * The patches that make `rows` read like `wanted`, which has the same ones: a
 * step of undo or redo. The ticks go last and from the top of the list down,
 * each worked out over what the ones before it changed.
 */
export function patchesTo(
  rows: readonly ChecklistRow[],
  wanted: readonly Omit<ChecklistRow, 'id'>[],
): RowPatch[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const fields = wanted.flatMap(({ key, checked: _, ...want }): RowPatch[] => {
    const row = byKey.get(key);
    const same =
      !row ||
      (row.text === want.text &&
        row.html === want.html &&
        row.indent === want.indent &&
        row.position === want.position);
    return same ? [] : [{ key, ...want }];
  });
  const ticked = new Map(wanted.map((w) => [w.key, w.checked]));
  const ticks: RowPatch[] = [];
  let now = applyPatches(rows, fields);
  for (const { key } of inOrder(now)) {
    const checked = ticked.get(key);
    if (checked === undefined || now.find((r) => r.key === key)?.checked === checked) continue;
    ticks.push({ key, checked });
    now = applyCheck(now, key, checked);
  }
  return [...fields, ...ticks];
}

// ------------------------------------------------------------------- the tree

/**
 * A row with the sub-items under it, in order. Keep's list is a tree of two
 * levels: a parent moves, and is deleted, with everything under it (measured
 * on keep.google.com, 2026-12-22).
 */
export function rowBlock(rows: readonly ChecklistRow[], key: string): ChecklistRow[] {
  const ordered = inOrder(rows);
  const at = ordered.findIndex((r) => r.key === key);
  const row = ordered[at];
  if (!row) return [];
  if (row.indent === 1) return [row];
  let end = at + 1;
  while (ordered[end]?.indent === 1) end += 1;
  return ordered.slice(at, end);
}

/** Positions for `count` new rows right after `afterKey` (null: at the top). */
export function positionsAfterRow(
  rows: readonly ChecklistRow[],
  afterKey: string | null,
  count = 1,
): string[] {
  const ordered = inOrder(rows);
  const next = afterKey === null ? 0 : ordered.findIndex((r) => r.key === afterKey) + 1;
  return positionsBetween(
    ordered[next - 1]?.position ?? null,
    ordered[next]?.position ?? null,
    count,
  );
}

/** The level of the rows that Enter and a paste add under a row: its own, or its sub-items'. */
export function levelUnder(rows: readonly ChecklistRow[], key: string): 0 | 1 {
  const block = rowBlock(rows, key);
  return block.length > 1 ? 1 : (block[0]?.indent ?? 0);
}

/**
 * Puts a row, sub-items and all, right after another one (null: at the top).
 * Unless `indent` says so, its level is the place's, as in Keep: under a row
 * that has sub-items, or between two of them, it becomes one of them, and so
 * do its own, since there is no third level; past the last it is a row of its
 * own.
 */
export function placeAfter(
  rows: readonly ChecklistRow[],
  key: string,
  afterKey: string | null,
  indent?: 0 | 1,
): RowPatch[] {
  const block = rowBlock(rows, key);
  const row = block[0];
  const moving = new Set(block.map((r) => r.key));
  const others = inOrder(rows).filter((r) => !moving.has(r.key));
  const at = afterKey === null ? -1 : others.findIndex((r) => r.key === afterKey);
  if (!row || (afterKey !== null && at === -1)) return [];

  const next = others[at + 1];
  const level = indent ?? (at !== -1 && next?.indent === 1 ? 1 : 0);
  const positions = positionsAfterRow(others, afterKey, block.length);
  const patches = block.map(
    (r, i): RowPatch => ({
      key: r.key,
      position: positions[i]!,
      ...(r === row && r.indent !== level ? { indent: level } : {}),
    }),
  );
  return openingParent(rows, patches);
}

/** A row still open takes the tick off the parent it lands under (Keep). */
function openingParent(rows: readonly ChecklistRow[], patches: RowPatch[]): RowPatch[] {
  const [first, ...rest] = patches;
  const next = inOrder(applyPatches(rows, patches));
  const at = next.findIndex((r) => r.key === first?.key);
  const row = next[at];
  if (!first || !row || row.checked || row.indent === 0) return patches;
  const parent = next.slice(0, at).findLast((r) => r.indent === 0);
  return parent?.checked ? [{ ...first, checked: false }, ...rest] : patches;
}

/**
 * Keep's Ctrl+Shift+O (1) and Ctrl+Shift+P (-1): one place down or up among
 * the rows on screen (`group`). A sub-item goes past its siblings and then
 * out of its parent; a parent goes past the whole of the next one.
 */
export function nudge(
  rows: readonly ChecklistRow[],
  group: readonly ChecklistRow[],
  key: string,
  delta: 1 | -1,
): RowPatch[] {
  const block = new Set(rowBlock(rows, key).map((r) => r.key));
  const isParent = block.size > 1;
  const screen = inOrder(group);
  const at = screen.findIndex((r) => r.key === key);
  if (at === -1) return [];
  if (delta === 1) {
    const next = screen.slice(at + 1).find((r) => !block.has(r.key));
    if (!next) return [];
    return placeAfter(rows, key, (isParent && rowBlock(rows, next.key).at(-1)?.key) || next.key);
  }
  const above = screen.slice(0, at);
  const previous = isParent ? above.findLast((r) => r.indent === 0) : above.at(-1);
  if (!previous) return [];
  return placeAfter(rows, key, above[above.indexOf(previous) - 1]?.key ?? null);
}

/**
 * Keep's Ctrl+]: the row becomes the last sub-item of the parent above it on
 * screen, its own sub-items with it. The first row has no one to go under.
 */
export function indentUnder(
  rows: readonly ChecklistRow[],
  group: readonly ChecklistRow[],
  key: string,
): RowPatch[] {
  const screen = inOrder(group);
  const at = screen.findIndex((r) => r.key === key);
  const parent = screen.slice(0, Math.max(at, 0)).findLast((r) => r.indent === 0);
  if (!parent || screen[at]?.indent === 1) return [];
  const last = rowBlock(rows, parent.key).at(-1)?.key ?? parent.key;
  const ordered = inOrder(rows);
  const under = ordered[ordered.findIndex((r) => r.key === last) + 1];
  if (under?.key === key) return openingParent(rows, [{ key, indent: 1 }]);
  // Completed rows, shown elsewhere, sit between the two.
  return placeAfter(rows, key, last, 1);
}

/**
 * Keep's Ctrl+[: a row of its own again, right where it is, and the sub-items
 * after it go under it.
 */
export function unindent(rows: readonly ChecklistRow[], key: string): RowPatch[] {
  if (rows.find((r) => r.key === key)?.indent !== 1) return [];
  const patches: RowPatch[] = [{ key, indent: 0 }];
  const [row, ...under] = rowBlock(applyPatches(rows, patches), key);
  const open = under.find((r) => !r.checked);
  if (row?.checked && open) patches.push({ key: open.key, checked: false });
  return patches;
}

/**
 * The sub-items of a row about to be joined to the one above it on screen:
 * they follow it there. Completed rows, shown elsewhere, may sit in between.
 */
export function adoptedBy(rows: readonly ChecklistRow[], key: string, intoKey: string): RowPatch[] {
  const [, ...under] = rowBlock(rows, key);
  const ordered = inOrder(rows);
  if (ordered[ordered.findIndex((r) => r.key === intoKey) + 1]?.key === key) return [];
  const moving = new Set([key, ...under.map((r) => r.key)]);
  const positions = positionsAfterRow(
    ordered.filter((r) => !moving.has(r.key)),
    intoKey,
    under.length,
  );
  return under.map((r, i) => ({ key: r.key, position: positions[i]! }));
}

// -------------------------------------------------------------------- ticking

/** Ticks or opens a row and what changes with it (`tickedAlong`). */
export function applyCheck(
  rows: readonly ChecklistRow[],
  key: string,
  checked: boolean,
): ChecklistRow[] {
  const along = tickedAlong(
    inOrder(rows).map((r) => ({ ...r, id: r.key })),
    key,
    checked,
  );
  const affected = new Set([key, ...along.map((r) => r.key)]);
  return rows.map((r) => (affected.has(r.key) && r.checked !== checked ? { ...r, checked } : r));
}

/**
 * `applyCheck` over raw items — the card preview toggles boxes without the
 * editor's local row state, and must cascade identically.
 */
export function checkItemWithCascade(
  items: NoteItem[],
  itemId: string,
  checked: boolean,
): NoteItem[] {
  const rows = applyCheck(rowsOfItems(items), itemId, checked);
  const nextChecked = new Map(rows.map((r) => [r.key, r.checked]));
  return items.map((i) => {
    const next = nextChecked.get(i.id) ?? i.checked;
    return next === i.checked ? i : { ...i, checked: next };
  });
}

// -------------------------------------------------------------------- display

export interface DisplayGroups<T = ChecklistRow> {
  unchecked: T[];
  checked: T[];
}

/** Display order: with move-to-bottom, checked rows group below; else inline. */
export function displayGroups<T extends Placed & { checked: boolean }>(
  rows: readonly T[],
  moveCheckedToBottom: boolean,
): DisplayGroups<T> {
  const ordered = inOrder(rows);
  if (!moveCheckedToBottom) return { unchecked: ordered, checked: [] };
  return {
    unchecked: ordered.filter((r) => !r.checked),
    checked: ordered.filter((r) => r.checked),
  };
}

/**
 * Whether the list calls for Keep's tip about indenting: a row could be
 * indented, and none has been yet.
 */
export function indentTipDue(
  rows: readonly Pick<ChecklistRow, 'checked' | 'indent'>[],
  moveCheckedToBottom: boolean,
): boolean {
  const open = rows.filter((r) => !(moveCheckedToBottom && r.checked));
  return open.length > 1 && rows.every((r) => r.indent === 0);
}

/** A line of the completed group; a `ghost` is there for the row under it. */
export interface CompletedRow {
  row: ChecklistRow;
  ghost: boolean;
}

/**
 * The completed group as Keep draws it: a sub-item done before its parent has
 * the parent over it, faded and out of reach, to say what it belongs to.
 */
export function completedRows(rows: readonly ChecklistRow[]): CompletedRow[] {
  const out: CompletedRow[] = [];
  let parent: ChecklistRow | null = null;
  for (const row of inOrder(rows)) {
    if (row.indent === 0) parent = row;
    if (!row.checked) continue;
    if (row.indent === 1 && parent && !parent.checked) {
      out.push({ row: parent, ghost: true });
      parent = null;
    }
    out.push({ row, ghost: false });
  }
  return out;
}

/**
 * The rows `n`/`p` walk: exactly what is on screen, in screen order. A
 * collapsed "Completed items" group is nothing to land on.
 */
export function selectableRows(groups: DisplayGroups, collapsed: boolean): ChecklistRow[] {
  return collapsed ? groups.unchecked : [...groups.unchecked, ...groups.checked];
}

/**
 * Where `n` (delta 1) / `p` (delta -1) put the selection. With nothing selected
 * yet — or with a selection that just went away — the walk starts at the end
 * the key is coming from, so `n` opens on the first row and `p` on the last.
 */
export function nextSelectedKey(
  selectable: readonly ChecklistRow[],
  current: string | null,
  delta: 1 | -1,
): string | null {
  if (selectable.length === 0) return null;
  const idx = current === null ? -1 : selectable.findIndex((r) => r.key === current);
  if (idx === -1) return (delta > 0 ? selectable[0] : selectable.at(-1))?.key ?? null;
  const next = selectable[idx + delta];
  // Both ends are walls: Keep does not wrap around.
  return next ? next.key : current;
}
