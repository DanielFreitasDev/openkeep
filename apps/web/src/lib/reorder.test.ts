import { describe, expect, it } from 'vitest';
import { slotUnder, withAt } from './reorder.js';

describe('slotUnder', () => {
  const heights = [38, 62, 38];

  it('counts the rows whose middle the lifted row’s top edge has passed', () => {
    expect(slotUnder(-20, heights)).toBe(0);
    expect(slotUnder(18, heights)).toBe(0);
    expect(slotUnder(19, heights)).toBe(1);
    // The second row is two lines tall: its middle is at 38 + 31.
    expect(slotUnder(68, heights)).toBe(1);
    expect(slotUnder(69, heights)).toBe(2);
    expect(slotUnder(119, heights)).toBe(3);
  });

  it('stays at the end past the last row, and at 0 in an empty list', () => {
    expect(slotUnder(5000, heights)).toBe(3);
    expect(slotUnder(5000, [])).toBe(0);
  });
});

describe('withAt', () => {
  it('puts the item in its slot, clamped to the list', () => {
    expect(withAt(['a', 'b'], 1, 'x')).toEqual(['a', 'x', 'b']);
    expect(withAt(['a', 'b'], 9, 'x')).toEqual(['a', 'b', 'x']);
    expect(withAt(['a', 'b'], -1, 'x')).toEqual(['x', 'a', 'b']);
  });
});
