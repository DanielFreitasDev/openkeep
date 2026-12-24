import { positionsBetween } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import type { ChecklistRow, RowPatch } from './checklist-logic.js';
import {
  adoptedBy,
  applyCheck,
  applyPatches,
  byPosition,
  completedRows,
  displayGroups,
  indentTipDue,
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

/** A list written as it reads: `aa bb >b1 *cc` has b1 under bb, and cc ticked. */
function list(text: string): ChecklistRow[] {
  const words = text.split(' ');
  const positions = positionsBetween(null, null, words.length);
  return words.map((word, i) => {
    const key = word.replace(/[>*]/g, '');
    return {
      key,
      id: key,
      text: key,
      html: '',
      checked: word.includes('*'),
      indent: word.includes('>') ? 1 : 0,
      position: positions[i]!,
    };
  });
}

const read = (rows: readonly ChecklistRow[]) =>
  [...rows]
    .sort(byPosition)
    .map((r) => `${r.indent ? '>' : ''}${r.checked ? '*' : ''}${r.key}`)
    .join(' ');

/** The open rows, as the editor shows them with "move checked items to bottom". */
const open = (rows: readonly ChecklistRow[]) => displayGroups(rows, true).unchecked;

describe('the list as a tree of two levels (measured on Keep, 2026-12-22)', () => {
  const up = (rows: ChecklistRow[], key: string) => nudge(rows, open(rows), key, -1);
  const down = (rows: ChecklistRow[], key: string) => nudge(rows, open(rows), key, 1);

  it.each<[string, string, (rows: ChecklistRow[]) => RowPatch[], string]>([
    ['a parent goes up', 'aa bb >b1 >b2 cc dd', (r) => up(r, 'bb'), 'bb >b1 >b2 aa cc dd'],
    ['down past a parent', 'aa bb >b1 >b2 cc dd', (r) => down(r, 'aa'), 'bb >aa >b1 >b2 cc dd'],
    ['down past a plain row', 'bb >b1 >b2 aa cc dd', (r) => down(r, 'aa'), 'bb >b1 >b2 cc aa dd'],
    ['down to the end', 'bb >b1 >b2 cc aa dd', (r) => down(r, 'aa'), 'bb >b1 >b2 cc dd aa'],
    ['a sub-item leaves below', 'bb >b1 >b2 cc aa', (r) => down(r, 'b2'), 'bb >b1 cc b2 aa'],
    ['a sub-item goes up', 'bb >b1 cc b2 aa dd', (r) => up(r, 'b2'), 'bb >b1 b2 cc aa dd'],
    ['a sub-item among its own', 'bb >b1 >b2 cc', (r) => down(r, 'b1'), 'bb >b2 b1 cc'],
    ['a parent past a parent', 'aa >a1 bb >b1 cc', (r) => down(r, 'aa'), 'bb >b1 aa >a1 cc'],
    ['the first row stays', 'aa bb', (r) => up(r, 'aa'), 'aa bb'],
    ['the last row stays', 'aa bb', (r) => down(r, 'bb'), 'aa bb'],
    [
      'dropped past a parent',
      'bb >b1 b2 cc aa dd',
      (r) => placeAfter(r, 'bb', 'aa'),
      'b2 cc aa bb >b1 dd',
    ],
    [
      'dropped among sub-items',
      'aa >a1 >a2 bb',
      (r) => placeAfter(r, 'bb', 'a1'),
      'aa >a1 >bb >a2',
    ],
    [
      'a parent under a parent',
      'aa >a1 bb >b1',
      (r) => placeAfter(r, 'bb', 'aa'),
      'aa >bb >b1 >a1',
    ],
    ['dropped at the top', 'aa >a1 bb', (r) => placeAfter(r, 'a1', null), 'a1 aa bb'],
    ['indented', 'bb >b1 dd', (r) => indentUnder(r, open(r), 'dd'), 'bb >b1 >dd'],
    [
      'indented, its own along',
      'aa bb >b1 cc',
      (r) => indentUnder(r, open(r), 'bb'),
      'aa >bb >b1 cc',
    ],
    ['no one to go under', 'aa bb', (r) => indentUnder(r, open(r), 'aa'), 'aa bb'],
    ['unindented, adopting', 'bb >b1 >b2 cc', (r) => unindent(r, 'b1'), 'bb b1 >b2 cc'],
    ['unindented, the last', 'bb >b1 >b2 cc', (r) => unindent(r, 'b2'), 'bb >b1 b2 cc'],
  ])('%s: %s', (_, before, act, after) => {
    const rows = list(before);
    expect(read(applyPatches(rows, act(rows)))).toBe(after);
  });

  it('goes past the completed rows it does not show', () => {
    const rows = list('aa *xx bb');
    expect(read(applyPatches(rows, down(rows, 'aa')))).toBe('*xx bb aa');
    // The new parent's hidden sub-items stay before the row that joins them.
    const tree = list('aa >*a1 *xx bb');
    expect(read(applyPatches(tree, indentUnder(tree, open(tree), 'bb')))).toBe('aa >*a1 >bb *xx');
  });

  it('an open row takes the tick off the parent it lands under', () => {
    const rows = list('*aa >*a1 bb');
    const patches = placeAfter(rows, 'bb', 'aa');
    expect(read(applyPatches(rows, patches))).toBe('aa >bb >*a1');
    // Out of its parent, a completed sub-item has the open one after it under it.
    const out = list('aa >*a1 >a2');
    expect(read(applyPatches(out, unindent(out, 'a1')))).toBe('aa a1 >a2');
  });

  it('writes what moved, and the level only of the row that was moved', () => {
    const rows = list('aa bb >b1 cc');
    expect(placeAfter(rows, 'bb', null)).toEqual([
      { key: 'bb', position: expect.any(String) },
      { key: 'b1', position: expect.any(String) },
    ]);
    expect(indentUnder(rows, rows, 'cc')).toEqual([{ key: 'cc', indent: 1 }]);
  });

  it('knows a row with its sub-items, and the level of what is added under it', () => {
    const rows = list('aa bb >b1 >b2 cc');
    expect(rowBlock(rows, 'bb').map((r) => r.key)).toEqual(['bb', 'b1', 'b2']);
    expect(rowBlock(rows, 'b1').map((r) => r.key)).toEqual(['b1']);
    expect(['aa', 'bb', 'b1'].map((key) => levelUnder(rows, key))).toEqual([0, 1, 1]);
  });

  it('the sub-items of a row joined to the one above follow it there', () => {
    const rows = list('aa *xx bb >b1 cc');
    const moved = applyPatches(rows, adoptedBy(rows, 'bb', 'aa')).filter((r) => r.key !== 'bb');
    expect(read(moved)).toBe('aa >b1 *xx cc');
    // Nothing in between: the merge alone leaves them in place.
    expect(adoptedBy(list('aa bb >b1'), 'bb', 'aa')).toEqual([]);
  });

  it('puts new rows between a row and the next', () => {
    const rows = list('aa bb');
    const [aa, bb] = rows.map((r) => r.position) as [string, string];
    const between = positionsAfterRow(rows, 'aa', 2);
    expect([aa, ...between, bb]).toEqual([aa, ...between, bb].sort());
    expect(positionsAfterRow(rows, null)[0]! < aa).toBe(true);
    expect(positionsAfterRow(rows, 'bb')[0]! > bb).toBe(true);
  });
});

describe('ticking', () => {
  it.each([
    ['a parent takes its sub-items', 'aa >a1 >a2 bb >b1', 'aa', true, '*aa >*a1 >*a2 bb >b1'],
    ['a sub-item goes alone', 'aa >a1 >a2', 'a1', true, 'aa >*a1 >a2'],
    ['opening a parent opens them', '*aa >*a1 >*a2', 'aa', false, 'aa >a1 >a2'],
    ['opening a sub-item opens its parent', '*aa >*a1 >*a2', 'a1', false, 'aa >a1 >*a2'],
  ] as const)('%s', (_, before, key, checked, after) => {
    expect(read(applyCheck(list(before), key, checked))).toBe(after);
  });
});

describe('undo and redo of a list', () => {
  const back = (from: string, to: string) => {
    const rows = list(from);
    const wanted = list(to).map(({ id: _, ...row }) => row);
    const patches = patchesTo(rows, wanted);
    expect(read(applyPatches(rows, patches))).toBe(to);
    return patches;
  };

  it('writes nothing for rows that already read as they should', () => {
    expect(back('aa >a1 *bb', 'aa >a1 *bb')).toEqual([]);
  });

  it('gives a parent’s tick back without losing the tick a sub-item had on its own', () => {
    // The parent was ticked with one sub-item already done: undone, only that one stays.
    expect(back('*aa >*a1 >*a2', 'aa >*a1 >a2')).toEqual([
      { key: 'aa', checked: false },
      { key: 'a1', checked: true },
    ]);
    expect(back('aa >*a1 >a2', '*aa >*a1 >*a2')).toEqual([{ key: 'aa', checked: true }]);
  });

  it('puts text, level and place back before the ticks', () => {
    const rows = list('aa bb >*b1');
    const wanted = list('*bb >*b1 aa').map(({ id: _, ...row }) => row);
    const patches = patchesTo(rows, wanted);
    expect(patches.at(-1)).toEqual({ key: 'bb', checked: true });
    expect(read(applyPatches(rows, patches))).toBe('*bb >*b1 aa');
  });
});

describe('what is on screen', () => {
  it('groups the completed rows below, or leaves them where they are', () => {
    const rows = list('*aa bb');
    const below = displayGroups(rows, true);
    expect(read(below.unchecked)).toBe('bb');
    expect(read(below.checked)).toBe('*aa');
    const inPlace = displayGroups(rows, false);
    expect(read(inPlace.unchecked)).toBe('*aa bb');
    expect(inPlace.checked).toEqual([]);
  });

  it('shows whose the completed sub-items are, once for each parent still open', () => {
    const shown = (text: string) =>
      completedRows(list(text)).map(({ row, ghost }) => (ghost ? `(${row.key})` : row.key));
    expect(shown('aa >*a1 >a2 >*a3 *bb >*b1 *cc')).toEqual(['(aa)', 'a1', 'a3', 'bb', 'b1', 'cc']);
    expect(shown('aa >a1')).toEqual([]);
  });
});

describe("Keep's tip about indenting", () => {
  it.each<[string, string, boolean]>([
    ['one row has nothing to go under', 'aa', false],
    ['two rows', 'aa bb', true],
    ['one is indented already', 'aa bb >b1', false],
    ['the completed one is in its own group', 'aa *bb', false],
    ['an indented completed row counts as indented', 'aa bb >*b1', false],
  ])('%s', (_name, rows, due) => {
    expect(indentTipDue(list(rows), true)).toBe(due);
  });

  it('counts completed rows when they stay in place', () => {
    expect(indentTipDue(list('aa *bb'), false)).toBe(true);
  });
});

describe('item selection (n / p)', () => {
  it('walks the completed group only while it is expanded', () => {
    const groups = displayGroups(list('aa *bb'), true);
    expect(selectableRows(groups, false).map((r) => r.key)).toEqual(['aa', 'bb']);
    expect(selectableRows(groups, true).map((r) => r.key)).toEqual(['aa']);
  });

  it('starts at the end the key comes from', () => {
    const rows = list('aa bb cc');
    expect(nextSelectedKey(rows, null, 1)).toBe('aa');
    expect(nextSelectedKey(rows, null, -1)).toBe('cc');
    // A selection that no longer exists reads as no selection at all.
    expect(nextSelectedKey(rows, 'gone', 1)).toBe('aa');
  });

  it('stops at both ends instead of wrapping', () => {
    const rows = list('aa bb');
    expect(nextSelectedKey(rows, 'aa', 1)).toBe('bb');
    expect(nextSelectedKey(rows, 'bb', 1)).toBe('bb');
    expect(nextSelectedKey(rows, 'aa', -1)).toBe('aa');
    expect(nextSelectedKey([], null, 1)).toBeNull();
  });
});
