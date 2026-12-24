import type { NoteItem } from '@openkeep/shared';
import { positionBetween } from '@openkeep/shared';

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

export const byPosition = (a: ChecklistRow, b: ChecklistRow) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.key < b.key ? -1 : 1;

/** Split text at the caret (Enter inside an item). */
export function splitText(text: string, caret: number): [string, string] {
  return [text.slice(0, caret), text.slice(caret)];
}

/** Keep rule: the FIRST item can never be indented. */
export function canIndent(rows: ChecklistRow[], key: string): boolean {
  const ordered = [...rows].sort(byPosition);
  const idx = ordered.findIndex((r) => r.key === key);
  return idx > 0;
}

/** How far right a row must travel for the drag to read as "indent". */
export const DRAG_INDENT_PX = 24;

/**
 * Keep parity: dragging a row to the right indents it, to the left un-indents.
 * Returns null when the horizontal travel is noise from a vertical reorder, or
 * when the row already sits at the level the gesture asks for — the caller
 * treats null as "leave the indent alone", so a plain reorder never rewrites it.
 */
export function indentFromDragX(dx: number, current: 0 | 1): 0 | 1 | null {
  if (dx >= DRAG_INDENT_PX) return current === 1 ? null : 1;
  if (dx <= -DRAG_INDENT_PX) return current === 0 ? null : 0;
  return null;
}

/**
 * The indent a dropped row ends up with. It is judged against where the row
 * LANDS, not where it started: dragged right AND to the top of the list it is
 * now the first item, which Keep never indents — and so is an indented row
 * that a plain reorder drops at the top, whatever the pointer did sideways.
 *
 * `landedPosition` is the row's new position when the drop moved it
 * (`undefined` when it stayed put).
 */
export function indentAfterDrop(
  rows: ChecklistRow[],
  key: string,
  landedPosition: string | undefined,
  dragX: number,
): 0 | 1 {
  const row = rows.find((r) => r.key === key);
  if (!row) return 0;
  const landed =
    landedPosition === undefined
      ? rows
      : rows.map((r) => (r.key === key ? { ...r, position: landedPosition } : r));
  const desired = indentFromDragX(dragX, row.indent) ?? row.indent;
  return desired === 1 && !canIndent(landed, key) ? 0 : desired;
}

/** Position for a row inserted after `afterKey` (null = start). */
export function positionAfterRow(rows: ChecklistRow[], afterKey: string | null): string {
  const ordered = [...rows].sort(byPosition);
  if (afterKey === null) {
    return positionBetween(null, ordered[0]?.position ?? null);
  }
  const idx = ordered.findIndex((r) => r.key === afterKey);
  const prev = ordered[idx];
  const next = ordered[idx + 1];
  return positionBetween(prev?.position ?? null, next?.position ?? null);
}

/** Position for a row moved to display index `to` (excluding itself). */
export function positionAtIndex(rows: ChecklistRow[], movingKey: string, to: number): string {
  const ordered = [...rows].sort(byPosition).filter((r) => r.key !== movingKey);
  const prev = ordered[to - 1];
  const next = ordered[to];
  return positionBetween(prev?.position ?? null, next?.position ?? null);
}

/**
 * Local mirror of the server cascade: toggling an indent-0 parent applies the
 * same `checked` to its contiguous following indent-1 run.
 */
export function applyCheck(
  rows: ChecklistRow[],
  key: string,
  checked: boolean,
): { rows: ChecklistRow[]; cascadedKeys: string[] } {
  const ordered = [...rows].sort(byPosition);
  const idx = ordered.findIndex((r) => r.key === key);
  const target = ordered[idx];
  if (!target) return { rows, cascadedKeys: [] };

  const affected = new Set<string>([key]);
  if (target.indent === 0) {
    for (let i = idx + 1; i < ordered.length; i++) {
      const child = ordered[i]!;
      if (child.indent !== 1) break;
      affected.add(child.key);
    }
  }
  return {
    rows: rows.map((r) => (affected.has(r.key) ? { ...r, checked } : r)),
    cascadedKeys: [...affected].filter((k) => k !== key),
  };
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
  const { rows } = applyCheck(
    items.map((i) => ({ ...i, key: i.id })),
    itemId,
    checked,
  );
  const nextChecked = new Map(rows.map((r) => [r.key, r.checked]));
  return items.map((i) => {
    const next = nextChecked.get(i.id) ?? i.checked;
    return next === i.checked ? i : { ...i, checked: next };
  });
}

export interface DisplayGroups {
  unchecked: ChecklistRow[];
  checked: ChecklistRow[];
}

/** Display order: with move-to-bottom, checked rows group below; else inline. */
export function displayGroups(rows: ChecklistRow[], moveCheckedToBottom: boolean): DisplayGroups {
  const ordered = [...rows].sort(byPosition);
  if (!moveCheckedToBottom) return { unchecked: ordered, checked: [] };
  return {
    unchecked: ordered.filter((r) => !r.checked),
    checked: ordered.filter((r) => r.checked),
  };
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

/**
 * The patch `Shift+N`/`Shift+P` apply: the neighbouring slot inside the row's
 * own display group (the "Completed items" divider is a wall), plus the same
 * first-item indent clamp the drag gesture applies — a row shifted to the top
 * of the list cannot stay indented. Null when there is nowhere to go.
 */
export function moveWithinGroup(
  rows: readonly ChecklistRow[],
  group: readonly ChecklistRow[],
  key: string,
  delta: 1 | -1,
): { position: string; indent?: 0 | 1 } | null {
  const ordered = [...group].sort(byPosition);
  const idx = ordered.findIndex((r) => r.key === key);
  const row = ordered[idx];
  if (!row) return null;
  const to = idx + delta;
  if (to < 0 || to >= ordered.length) return null;

  const position = positionAtIndex(ordered, key, to);
  const landed = rows.map((r) => (r.key === key ? { ...r, position } : r));
  return row.indent === 1 && !canIndent(landed, key) ? { position, indent: 0 } : { position };
}

/** A saved list's items as rows. */
export const rowsOfItems = (items: readonly NoteItem[]): ChecklistRow[] =>
  items.map((item) => ({ ...item, key: item.id }));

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
  for (const row of [...rows].sort(byPosition)) {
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
