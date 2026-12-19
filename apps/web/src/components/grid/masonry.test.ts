import { describe, expect, it } from 'vitest';
import {
  columnsForWidth,
  gridMetrics,
  gridWidth,
  layoutMasonry,
  masonryEngine,
} from './masonry.js';

const item = (id: string, height: number) => ({ id, height });

describe('layoutMasonry', () => {
  it('flows items in order into the shortest column (leftmost tie-break)', () => {
    const { rects } = layoutMasonry([item('a', 100), item('b', 50), item('c', 10)], 2, 240, 16);
    expect(rects.get('a')).toEqual({ x: 0, y: 0 });
    expect(rects.get('b')).toEqual({ x: 256, y: 0 });
    // b's column (50) is shorter than a's (100) → c goes under b.
    expect(rects.get('c')).toEqual({ x: 256, y: 66 });
  });

  it('computes container height as the tallest column minus trailing gutter', () => {
    const { containerHeight } = layoutMasonry([item('a', 100), item('b', 30)], 2, 240, 16);
    expect(containerHeight).toBe(100);
  });

  it('handles a single column (list view)', () => {
    const { rects, containerHeight } = layoutMasonry([item('a', 40), item('b', 60)], 1, 600, 16);
    expect(rects.get('a')).toEqual({ x: 0, y: 0 });
    expect(rects.get('b')).toEqual({ x: 0, y: 56 });
    expect(containerHeight).toBe(116);
  });

  it('is stable for empty input', () => {
    const { rects, containerHeight } = layoutMasonry([], 3);
    expect(rects.size).toBe(0);
    expect(containerHeight).toBe(0);
  });

  it('never assigns overlapping rects in a column', () => {
    const items = Array.from({ length: 50 }, (_, i) => item(`n${i}`, 20 + ((i * 37) % 180)));
    const { rects } = layoutMasonry(items, 4, 240, 16);
    const byCol = new Map<number, { y: number; h: number }[]>();
    items.forEach((it) => {
      const r = rects.get(it.id);
      if (!r) throw new Error('missing rect');
      const col = r.x / 256;
      const list = byCol.get(col) ?? [];
      list.push({ y: r.y, h: it.height });
      byCol.set(col, list);
    });
    for (const list of byCol.values()) {
      list.sort((a, b) => a.y - b.y);
      for (let i = 1; i < list.length; i++) {
        expect(list[i]!.y).toBeGreaterThanOrEqual(list[i - 1]!.y + list[i - 1]!.h);
      }
    }
  });
});

describe('columnsForWidth', () => {
  it('matches Keep: floor((w-16)/(240+16)), min 1', () => {
    expect(columnsForWidth(272)).toBe(1);
    expect(columnsForWidth(527)).toBe(1);
    expect(columnsForWidth(528)).toBe(2);
    // keep.google.com at a 1440px window (1148px of content): four columns.
    expect(columnsForWidth(1148)).toBe(4);
    expect(columnsForWidth(1295)).toBe(4);
    expect(columnsForWidth(1296)).toBe(5);
    expect(columnsForWidth(100)).toBe(1);
  });
});

describe('gridWidth', () => {
  it('accounts for inner gutters only', () => {
    expect(gridWidth(1)).toBe(240);
    expect(gridWidth(3)).toBe(240 * 3 + 32);
  });
});

describe('gridMetrics', () => {
  it('keeps Keep web’s 240px columns, down to one', () => {
    expect(gridMetrics(1148, 'grid', 'desktop')).toEqual({ cols: 4, cardW: 240, gutter: 16 });
    expect(gridMetrics(420, 'grid', 'desktop')).toEqual({ cols: 1, cardW: 240, gutter: 16 });
  });

  it('runs the list view one column up to 600px', () => {
    expect(gridMetrics(1148, 'list', 'desktop')).toEqual({ cols: 1, cardW: 600, gutter: 16 });
    expect(gridMetrics(420, 'list', 'desktop')).toEqual({ cols: 1, cardW: 420, gutter: 16 });
  });

  it('below 600px runs one column the page’s width, 8px apart, grid or list', () => {
    expect(gridMetrics(384, 'grid', 'compact')).toEqual({ cols: 1, cardW: 384, gutter: 8 });
    expect(gridMetrics(384, 'list', 'compact')).toEqual({ cols: 1, cardW: 384, gutter: 8 });
  });

  it('gives the phone layer the Keep app’s 2-up grid and full-width list', () => {
    expect(gridMetrics(400, 'grid', 'phone')).toEqual({ cols: 2, cardW: 194, gutter: 12 });
    expect(gridMetrics(400, 'list', 'phone')).toEqual({ cols: 1, cardW: 400, gutter: 12 });
    // A tablet's wider section is back on Keep web's columns.
    expect(gridMetrics(700, 'grid', 'phone')).toEqual({ cols: 2, cardW: 240, gutter: 16 });
  });

  it('lays out one column before the section is measured', () => {
    expect(gridMetrics(0, 'grid', 'compact').cols).toBe(1);
    expect(gridMetrics(0, 'grid', 'phone').cols).toBe(1);
    expect(gridMetrics(0, 'grid', 'desktop').cols).toBe(1);
  });
});

describe('masonryEngine', () => {
  const base = { nativeSupported: true, virtualized: false, dragging: false, measured: true };

  it('uses grid-lanes when the browser has it and the section allows it', () => {
    expect(masonryEngine(base)).toBe('native');
  });

  it('falls back to the JS engine without support, while virtualized, mid-drag or unmeasured', () => {
    expect(masonryEngine({ ...base, nativeSupported: false })).toBe('js');
    expect(masonryEngine({ ...base, virtualized: true })).toBe('js');
    expect(masonryEngine({ ...base, dragging: true })).toBe('js');
    expect(masonryEngine({ ...base, measured: false })).toBe('js');
  });
});
