import { describe, expect, it } from 'vitest';
import { tickedAlong } from './item-tree.js';

/** `a`, `>b` (a sub-item), `a*` (ticked). */
const list = (...names: string[]) =>
  names.map((name) => ({
    id: name.replace(/[>*]/g, ''),
    indent: name.startsWith('>') ? 1 : 0,
    checked: name.endsWith('*'),
  }));
const ids = (items: { id: string }[]) => items.map((i) => i.id);

describe('tickedAlong', () => {
  it('takes the sub-items of a parent along, and no one else’s', () => {
    const items = list('a', 'b', '>b1', '>b2*', 'c', '>c1');
    expect(ids(tickedAlong(items, 'b', true))).toEqual(['b1']);
    expect(ids(tickedAlong(list('b*', '>b1*', '>b2'), 'b', false))).toEqual(['b1']);
  });

  it('leaves the parent alone when a sub-item is ticked', () => {
    expect(tickedAlong(list('a', '>a1', '>a2*'), 'a1', true)).toEqual([]);
  });

  it('opens a ticked parent when one of its sub-items is opened', () => {
    const items = list('a*', 'b*', '>b1*', '>b2*');
    expect(ids(tickedAlong(items, 'b2', false))).toEqual(['b']);
    expect(tickedAlong(list('b', '>b1*'), 'b1', false)).toEqual([]);
  });

  it('has nothing to say about an item that is not there, or has no parent', () => {
    expect(tickedAlong(list('a'), 'zz', true)).toEqual([]);
    expect(tickedAlong(list('>a1*', 'b'), 'a1', false)).toEqual([]);
  });
});
