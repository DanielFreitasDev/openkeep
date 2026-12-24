import { describe, expect, it } from 'vitest';
import { cardAspects, collageLayout } from './collage.js';

/** Keep's collage, against the boxes measured on keep.google.com on 2026-12-22. */
describe('collage', () => {
  // The fixtures' width over height, in the order they were picked.
  const m = [3 / 2, 2 / 3, 1, 4, 3 / 4, 16 / 9, 1 / 3, 3 / 2];
  /** Boxes in pixels at `width`, as Chrome reports them on Keep: x, y, width, height. */
  const boxesAt = (aspects: number[], width: number) =>
    collageLayout(aspects).boxes.map((b) => [b.x, b.y, b.width, b.height].map((v) => v * width));
  const near = (actual: number[][], expected: number[][]) => {
    expect(actual).toHaveLength(expected.length);
    // Within Chrome's 1/64px units, twice: Keep rounds each number down.
    for (const [i, box] of expected.entries())
      for (const [k, value] of box.entries())
        expect(Math.abs((actual[i]?.[k] ?? Number.NaN) - value)).toBeLessThan(0.04);
  };
  const rowSizes = (count: number) => {
    const rows = new Map<number, number>();
    for (const box of collageLayout(Array(count).fill(1)).boxes)
      rows.set(box.y, (rows.get(box.y) ?? 0) + 1);
    return [...rows.values()];
  };

  it('fills rows of three and leaves the odd ones to the first row', () => {
    expect(rowSizes(0)).toEqual([]);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(rowSizes)).toEqual([
      [1],
      [2],
      [3],
      [1, 3],
      [2, 3],
      [3, 3],
      [1, 3, 3],
      [2, 3, 3],
    ]);
  });

  it('puts every picture where Keep puts it on a card', () => {
    near(boxesAt(m.slice(0, 2), 238), [
      [0, 0, 163.766, 109.172],
      [165.203, 0, 72.781, 109.172],
    ]);
    near(boxesAt(m.slice(0, 4), 238), [
      [0, 0, 238, 158.656],
      [0, 160.078, 27.656, 41.484],
      [29.078, 160.078, 41.484, 41.484],
      [72.016, 160.078, 165.969, 41.484],
    ]);
    near(boxesAt(m.slice(0, 5), 238).slice(2), [
      [0, 110.594, 40.891, 40.891],
      [42.313, 110.594, 163.578, 40.891],
      [207.328, 110.594, 30.656, 40.891],
    ]);
    expect(collageLayout(m.slice(0, 6)).height * 238).toBeCloseTo(111.7, 1);
  });

  it('follows the same rule in the open note', () => {
    near(boxesAt(m.slice(0, 7), 598), [
      [0, 0, 598, 398.66],
      [0, 402.23, 69.5, 104.25],
      [73.09, 402.23, 104.25, 104.25],
      [180.94, 402.23, 417.05, 104.25],
      [0, 510.09, 154.88, 206.48],
      [158.45, 510.09, 367.11, 206.48],
      [529.16, 510.09, 68.83, 206.48],
    ]);
  });

  it('shows a card’s first six pictures', () => {
    expect(cardAspects(m)).toEqual(m.slice(0, 6));
  });

  it('keeps every picture of a card within 5:1 either way, alone or in a row', () => {
    expect(cardAspects([1600 / 120])).toEqual([5]);
    expect(cardAspects([200 / 2000])).toEqual([0.2]);
    expect(cardAspects([1.5])).toEqual([1.5]);
    near(boxesAt(cardAspects([1600 / 120, 1]), 238), [
      [0, 0, 197.14, 39.42],
      [198.56, 0, 39.42, 39.42],
    ]);
    near(boxesAt(cardAspects([200 / 2000, 1]), 238), [
      [0, 0, 39.42, 197.14],
      [40.84, 0, 197.14, 197.14],
    ]);
  });
});
