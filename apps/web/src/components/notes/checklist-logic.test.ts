import { describe, expect, it } from 'vitest';
import type { ChecklistRow } from './checklist-logic.js';
import {
  applyCheck,
  canIndent,
  DRAG_INDENT_PX,
  displayGroups,
  indentAfterDrop,
  indentFromDragX,
  moveWithinGroup,
  nextSelectedKey,
  positionAfterRow,
  positionAtIndex,
  selectableRows,
  splitText,
} from './checklist-logic.js';

let n = 0;
const row = (over: Partial<ChecklistRow>): ChecklistRow => {
  n += 1;
  return {
    key: `k${n}`,
    id: `id${n}`,
    text: `item ${n}`,
    html: '',
    checked: false,
    indent: 0,
    position: `a${String(n).padStart(3, '0')}`,
    ...over,
  };
};

describe('checklist logic', () => {
  it('splits text at the caret', () => {
    expect(splitText('milk and eggs', 4)).toEqual(['milk', ' and eggs']);
    expect(splitText('abc', 0)).toEqual(['', 'abc']);
    expect(splitText('abc', 3)).toEqual(['abc', '']);
  });

  it('never allows indenting the first item', () => {
    const rows = [row({}), row({})];
    expect(canIndent(rows, rows[0]!.key)).toBe(false);
    expect(canIndent(rows, rows[1]!.key)).toBe(true);
  });

  it('reads horizontal drag travel as indent, and small travel as nothing', () => {
    expect(indentFromDragX(DRAG_INDENT_PX, 0)).toBe(1);
    expect(indentFromDragX(-DRAG_INDENT_PX, 1)).toBe(0);
    // Below the threshold the gesture is a plain reorder, in either direction.
    expect(indentFromDragX(DRAG_INDENT_PX - 1, 0)).toBeNull();
    expect(indentFromDragX(1 - DRAG_INDENT_PX, 1)).toBeNull();
    // Already at the level the gesture asks for: nothing to write.
    expect(indentFromDragX(DRAG_INDENT_PX * 4, 1)).toBeNull();
    expect(indentFromDragX(-DRAG_INDENT_PX * 4, 0)).toBeNull();
  });

  it('computes insert positions between neighbors', () => {
    const rows = [row({ position: 'a0' }), row({ position: 'a2' })];
    const afterFirst = positionAfterRow(rows, rows[0]!.key);
    expect(afterFirst > 'a0' && afterFirst < 'a2').toBe(true);
    const atStart = positionAfterRow(rows, null);
    expect(atStart < 'a0').toBe(true);
    const atEnd = positionAfterRow(rows, rows[1]!.key);
    expect(atEnd > 'a2').toBe(true);
  });

  it('computes move-to-index positions excluding the moving row', () => {
    const rows = [row({ position: 'a0' }), row({ position: 'a1' }), row({ position: 'a2' })];
    const moved = positionAtIndex(rows, rows[2]!.key, 0);
    expect(moved < 'a0').toBe(true);
    const middle = positionAtIndex(rows, rows[0]!.key, 1);
    expect(middle > 'a1' && middle < 'a2').toBe(true);
  });

  it('cascades parent check to its indent-1 run only', () => {
    const rows = [
      row({ position: 'a0', indent: 0 }),
      row({ position: 'a1', indent: 1 }),
      row({ position: 'a2', indent: 1 }),
      row({ position: 'a3', indent: 0 }),
      row({ position: 'a4', indent: 1 }),
    ];
    const { rows: next, cascadedKeys } = applyCheck(rows, rows[0]!.key, true);
    expect(cascadedKeys.sort()).toEqual([rows[1]!.key, rows[2]!.key].sort());
    expect(next.filter((r) => r.checked)).toHaveLength(3);
    expect(next.find((r) => r.key === rows[4]!.key)?.checked).toBe(false);
  });

  it('checking a child does not cascade', () => {
    const rows = [row({ indent: 0, position: 'a0' }), row({ indent: 1, position: 'a1' })];
    const { cascadedKeys } = applyCheck(rows, rows[1]!.key, true);
    expect(cascadedKeys).toEqual([]);
  });

  it('groups checked rows below when move-to-bottom is on, inline otherwise', () => {
    const rows = [row({ position: 'a0', checked: true }), row({ position: 'a1', checked: false })];
    const grouped = displayGroups(rows, true);
    expect(grouped.unchecked.map((r) => r.position)).toEqual(['a1']);
    expect(grouped.checked.map((r) => r.position)).toEqual(['a0']);

    const inline = displayGroups(rows, false);
    expect(inline.unchecked.map((r) => r.position)).toEqual(['a0', 'a1']);
    expect(inline.checked).toEqual([]);
  });
});

describe('item selection (n / p)', () => {
  it('walks the completed group only while it is expanded', () => {
    const rows = [row({ position: 'a0' }), row({ position: 'a1', checked: true })];
    const groups = displayGroups(rows, true);
    expect(selectableRows(groups, false).map((r) => r.position)).toEqual(['a0', 'a1']);
    expect(selectableRows(groups, true).map((r) => r.position)).toEqual(['a0']);
  });

  it('starts at the end the key comes from', () => {
    const rows = [row({}), row({}), row({})];
    expect(nextSelectedKey(rows, null, 1)).toBe(rows[0]!.key);
    expect(nextSelectedKey(rows, null, -1)).toBe(rows[2]!.key);
    // A selection that no longer exists reads as no selection at all.
    expect(nextSelectedKey(rows, 'gone', 1)).toBe(rows[0]!.key);
  });

  it('stops at both ends instead of wrapping', () => {
    const rows = [row({}), row({})];
    expect(nextSelectedKey(rows, rows[0]!.key, 1)).toBe(rows[1]!.key);
    expect(nextSelectedKey(rows, rows[1]!.key, 1)).toBe(rows[1]!.key);
    expect(nextSelectedKey(rows, rows[0]!.key, -1)).toBe(rows[0]!.key);
    expect(nextSelectedKey([], null, 1)).toBeNull();
  });
});

describe('item move (Shift+N / Shift+P)', () => {
  it('swaps with the neighbouring slot and refuses to leave the list', () => {
    const rows = [row({ position: 'a0' }), row({ position: 'a1' }), row({ position: 'a2' })];
    const down = moveWithinGroup(rows, rows, rows[0]!.key, 1);
    expect(down?.position).toSatisfy((p: string) => p > 'a1' && p < 'a2');
    const up = moveWithinGroup(rows, rows, rows[2]!.key, -1);
    expect(up?.position).toSatisfy((p: string) => p > 'a0' && p < 'a1');

    expect(moveWithinGroup(rows, rows, rows[0]!.key, -1)).toBeNull();
    expect(moveWithinGroup(rows, rows, rows[2]!.key, 1)).toBeNull();
  });

  it('un-indents a row it lifts to the top, like the drag gesture does', () => {
    const rows = [row({ position: 'a0' }), row({ position: 'a1', indent: 1 })];
    expect(moveWithinGroup(rows, rows, rows[1]!.key, -1)?.indent).toBe(0);
  });

  it('treats the completed divider as a wall', () => {
    const rows = [
      row({ position: 'a0' }),
      row({ position: 'a1' }),
      row({ position: 'a2', checked: true }),
    ];
    const { unchecked, checked } = displayGroups(rows, true);
    // The last unchecked row has nowhere to go: the checked one is not a slot.
    expect(moveWithinGroup(rows, unchecked, rows[1]!.key, 1)).toBeNull();
    // And the lone checked row moves nowhere inside its own group.
    expect(moveWithinGroup(rows, checked, rows[2]!.key, -1)).toBeNull();
  });
});

describe('the indent a dropped row lands with', () => {
  /** Three rows, the middle one indented — the shape the audit's e2e builds. */
  const list = () => {
    const rows = [
      row({ key: 'a', position: 'a1' }),
      row({ key: 'b', position: 'a2', indent: 1 }),
      row({ key: 'c', position: 'a3' }),
    ];
    return rows;
  };

  it('puts an indented row dragged to the top at indent 0', () => {
    const rows = list();
    const top = positionAtIndex(rows, 'b', 0);
    expect(top < 'a1').toBe(true);
    // A plain reorder: no sideways travel at all.
    expect(indentAfterDrop(rows, 'b', top, 0)).toBe(0);
    // Sideways noise below the threshold is no different.
    expect(indentAfterDrop(rows, 'b', top, DRAG_INDENT_PX - 1)).toBe(0);
    // Even a drag further right cannot indent the first item.
    expect(indentAfterDrop(rows, 'b', top, DRAG_INDENT_PX * 3)).toBe(0);
  });

  it('puts a row dragged right AND to the top at indent 0', () => {
    const rows = list();
    const top = positionAtIndex(rows, 'c', 0);
    expect(indentAfterDrop(rows, 'c', top, DRAG_INDENT_PX * 2)).toBe(0);
  });

  it('keeps the indent of an indented row that stays below the first item', () => {
    const rows = list();
    const after = positionAtIndex(rows, 'b', 2);
    expect(indentAfterDrop(rows, 'b', after, 0)).toBe(1);
    // Not moved at all, not pushed sideways: nothing changes.
    expect(indentAfterDrop(rows, 'b', undefined, 0)).toBe(1);
  });

  it('indents a row that lands below the first item, and un-indents on a left drag', () => {
    const rows = list();
    expect(indentAfterDrop(rows, 'c', undefined, DRAG_INDENT_PX)).toBe(1);
    expect(indentAfterDrop(rows, 'b', undefined, -DRAG_INDENT_PX)).toBe(0);
  });

  it('judges the first item by where it lands, not where it started', () => {
    const rows = list();
    // The first row dragged right while staying first: still never indented.
    expect(indentAfterDrop(rows, 'a', undefined, DRAG_INDENT_PX * 2)).toBe(0);
    // The first row dragged down under another: it may indent there.
    const below = positionAtIndex(rows, 'a', 1);
    expect(indentAfterDrop(rows, 'a', below, DRAG_INDENT_PX * 2)).toBe(1);
  });
});
