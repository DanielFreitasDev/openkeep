import type { DrawingStroke } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import {
  DRAWING_COLORS,
  DRAWING_SIZES,
  inkBounds,
  inkBytes,
  inkGlyphOpacity,
  PAPER_ROOM,
  pictureFrame,
  pointInPolygon,
  strokeHitsPoint,
  strokesInPolygon,
  translateStroke,
} from './drawing.js';

const stroke = (points: number[], size = 4): DrawingStroke => ({
  tool: 'pen',
  color: '#000000',
  size,
  points,
});

describe('drawing engine', () => {
  it('inkBounds covers points expanded by half the stroke width', () => {
    expect(inkBounds([stroke([10, 20, 110, 220], 8)])).toEqual({
      left: 6,
      top: 16,
      right: 114,
      bottom: 224,
    });
  });

  it('inkBounds is null for an empty page', () => {
    expect(inkBounds([])).toBeNull();
  });

  it('the eraser hit-test hits along segments, not only at vertices', () => {
    const s = stroke([0, 0, 100, 0], 4);
    expect(strokeHitsPoint(s, 50, 3, 2)).toBe(true);
    expect(strokeHitsPoint(s, 50, 20, 2)).toBe(false);
  });

  it('a pen stroke is as wide to touch, and to measure, as it is there', () => {
    const swelling: DrawingStroke = {
      ...stroke([0, 50, 100, 50, 200, 50], 10),
      widths: [2, 4, 40],
    };
    expect(strokeHitsPoint(swelling, 20, 60, 2)).toBe(false);
    expect(strokeHitsPoint(swelling, 180, 60, 2)).toBe(true);
    expect(inkBounds([swelling])).toEqual({ left: -1, top: 30, right: 220, bottom: 70 });
  });

  it('single-point strokes (dots) are hit-testable', () => {
    const dot = stroke([30, 30], 10);
    expect(strokeHitsPoint(dot, 33, 33, 1)).toBe(true);
    expect(strokeHitsPoint(dot, 45, 45, 1)).toBe(false);
  });

  it('palette and sizes mirror Keep (28 swatches, 8 dots)', () => {
    expect(DRAWING_COLORS).toHaveLength(28);
    expect(new Set(DRAWING_COLORS).size).toBe(28);
    expect(DRAWING_SIZES).toHaveLength(8);
  });
});

// A 100×100 loop around the origin corner.
const square = [0, 0, 100, 0, 100, 100, 0, 100];

describe('lasso selection', () => {
  it('point-in-polygon ignores what the loop only passes by', () => {
    expect(pointInPolygon(square, 50, 50)).toBe(true);
    expect(pointInPolygon(square, 150, 50)).toBe(false);
  });

  it('takes a stroke only when the loop encloses all of it', () => {
    const inside = stroke([10, 10, 90, 90]);
    const halfIn = stroke([90, 90, 190, 90]);
    const outside = stroke([300, 300, 320, 320]);
    expect(strokesInPolygon([inside, halfIn, outside], square)).toEqual([inside]);
  });

  it('a lasso needs three points to enclose anything', () => {
    expect(strokesInPolygon([stroke([10, 10, 20, 20])], [0, 0, 100, 100])).toEqual([]);
  });

  it('translating a stroke moves every point and is exactly reversible', () => {
    const s = stroke([10, 20, 30, 40]);
    translateStroke(s, 5, -5);
    expect(s.points).toEqual([15, 15, 35, 35]);
    translateStroke(s, -5, 5);
    expect(s.points).toEqual([10, 20, 30, 40]);
  });
});

describe('toolbar glyph colour', () => {
  /** #424242 faded to `alpha` over the white bar, and its contrast with white. */
  const restingContrast = (alpha: number) => {
    const level = 0x42 * alpha + 255 * (1 - alpha);
    const c = level / 255;
    const lin = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return 1.05 / (lin + 0.05);
  };

  it('fades the glyph as Keep does: 87% once picked', () => {
    expect(inkGlyphOpacity(true)).toBe(0.87);
  });

  it('keeps a resting glyph at the 3:1 a control needs, where Keep’s 54% falls short', () => {
    expect(restingContrast(0.54)).toBeLessThan(3);
    expect(restingContrast(inkGlyphOpacity(false))).toBeGreaterThanOrEqual(3);
    expect(Math.round(0x42 * inkGlyphOpacity(false) + 255 * (1 - inkGlyphOpacity(false)))).toBe(
      0x94,
    );
  });

  it('keeps the 28 inks and 8 sizes Keep offers', () => {
    expect(DRAWING_COLORS).toHaveLength(28);
    expect(DRAWING_SIZES).toHaveLength(8);
  });
});

/** What the note shows of a page (MATRIX DRAW-08). */
describe('the picture of a drawing', () => {
  // Keep's drawing editor in a 1440×900 window: 56px of toolbar, 844 of paper.
  const page = { width: 1440, height: 844 };
  const room = page.height * PAPER_ROOM;
  const line = (windowY: number) => stroke([300, windowY - 56, 700, windowY - 56]);

  // Heights read off the pictures Keep made of one line drawn at each of these
  // places (2026-12-23); its pen is a pixel or two thicker or thinner than 4.
  it.each([
    [[100], 844],
    [[200], 844],
    [[400], 1021],
    [[600], 1220],
    [[700], 1321],
    [[800], 1420],
    [[300, 320], 941],
    [[300, 700], 1321],
  ])('with lines %j px down the window is as high as Keep’s', (at, height) => {
    const frame = pictureFrame({ ...page, strokes: at.map(line) }, room);
    expect(Math.abs(frame.height - height)).toBeLessThanOrEqual(2);
  });

  it('starts a tenth of the width above the ink, or at the top of the page', () => {
    expect(pictureFrame({ ...page, strokes: [line(500)] }, room).top).toBe(442 - 144);
    expect(pictureFrame({ ...page, strokes: [line(100)] }, room).top).toBe(0);
  });

  it('is the bare page when there is no ink, and never more than twice as high as wide', () => {
    expect(pictureFrame({ ...page, strokes: [] }, room)).toEqual({ top: 0, height: 844 });
    const long = { width: 400, height: 4000 };
    expect(pictureFrame({ ...long, strokes: [] }, room).height).toBe(800);
    expect(pictureFrame({ ...long, strokes: [stroke([10, 3900])] }, room)).toEqual({
      top: 3858,
      height: 800,
    });
  });

  it('counts the bytes the ink takes', () => {
    const strokes = [stroke([1, 2, 3, 4]), stroke([5, 6])];
    expect(inkBytes([])).toBe(0);
    expect(inkBytes(strokes)).toBe(JSON.stringify(strokes).length - 1);
  });
});
