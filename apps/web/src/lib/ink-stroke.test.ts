import type { DrawingTool } from '@openkeep/shared';
import { LIMITS } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import { startInk } from './ink-stroke.js';

type Path = (travelled: number) => [number, number];

/** Draw `length` px of a path at a steady speed, with the mouse reporting every `every` ms. */
function draw(
  path: Path,
  { tool = 'pen' as DrawingTool, size = 19, length = 1200, speed = 0.8, every = 8, scale = 1 } = {},
) {
  const ink = startInk({ tool, color: '#000000', size }, ...path(0), 0, scale);
  let at = 0;
  for (let s = speed * every; s < length; s += speed * every) {
    at += every;
    ink.move(...path(s), at);
  }
  return ink.end(...path(length), at + every);
}

const across: Path = (s) => [60 + s, 200];
const loop =
  (radius: number): Path =>
  (s) => [300 + radius * Math.cos(s / radius), 300 + radius * Math.sin(s / radius)];

/** The width of a stroke where it has settled, two thirds of the way along. */
const settled = (widths: number[] | undefined) =>
  widths?.[Math.floor((widths.length * 2) / 3)] ?? Number.NaN;

/** The distance of a loop's points from its centre, once under way. */
function radii(points: number[]) {
  const out: number[] = [];
  for (let i = Math.floor(points.length / 6) * 2; i < points.length * 0.75; i += 2) {
    out.push(Math.hypot((points[i] ?? 0) - 300, (points[i + 1] ?? 0) - 300));
  }
  return out;
}

describe('the ink stroke', () => {
  it('keeps a straight line straight and ends it where the pointer lifted', () => {
    const s = draw(across, { tool: 'marker' });
    expect(s.points.slice(0, 2)).toEqual([60, 200]);
    expect(s.points.filter((_, i) => i % 2).every((y) => y === 200)).toBe(true);
    expect(s.points.at(-2)).toBeCloseTo(1260, 1);
    expect(s.size).toBe(19);
    expect(s.widths).toBeUndefined();
  });

  it('follows a wide curve and tightens a quick loop, as a weight on a spring does', () => {
    const wide = radii(draw(loop(110), { tool: 'marker', length: 660 }).points);
    for (const r of wide) expect(Math.abs(r - 110)).toBeLessThan(1);
    // The same pen around a 24px loop, 86 radians a second.
    const quick = radii(draw(loop(24), { tool: 'marker', length: 900, speed: 2.1 }).points);
    expect(Math.max(...quick)).toBeLessThan(14);
  });

  it('smooths a trembling hand', () => {
    const tremble: Path = (s) => [60 + s, 200 + (Math.round(s / 3) % 2 ? 1 : -1)];
    const ys = draw(tremble, { tool: 'marker', speed: 0.4 }).points.filter((_, i) => i % 2);
    const settledYs = ys.slice(20, -20);
    expect(Math.max(...settledYs) - Math.min(...settledYs)).toBeLessThan(0.7);
  });

  // Measured on keep.google.com at the fifth size (19px): the width the pen
  // settles at, by speed in px/ms.
  it.each([
    [0.12, 5],
    [0.35, 7],
    [0.5, 9],
    [0.8, 14],
    [1.25, 21.5],
    [1.75, 28],
    [2.3, 31.5],
  ])('at %f px/ms the pen is %f px wide, whatever the mouse’s rate', (speed, width) => {
    for (const every of [1, 8, 16]) {
      const { widths } = draw(across, { speed, every });
      expect(Math.abs(settled(widths) - width)).toBeLessThan(0.8);
    }
  });

  it('opens gradually, one width per point, and reports the average as its size', () => {
    const { points, widths = [], size } = draw(across, { speed: 3 });
    expect(widths).toHaveLength(points.length / 2);
    expect(widths[0]).toBe(3.8);
    for (let i = 1; i < widths.length; i++) {
      const travelled = (points[i * 2] ?? 0) - (points[i * 2 - 2] ?? 0);
      const opened = Math.abs((widths[i] ?? 0) - (widths[i - 1] ?? 0));
      expect(opened).toBeLessThanOrEqual(travelled * 0.039 + 0.011);
    }
    expect(size).toBeCloseTo(widths.reduce((sum, w) => sum + w, 0) / widths.length, 1);
  });

  it('thins the pen in a tight turn', () => {
    const straight = settled(draw(across, { speed: 0.9 }).widths);
    const turning = settled(draw(loop(24), { speed: 0.9 }).widths);
    expect(turning).toBeLessThan(straight * 0.6);
  });

  it('reads the hand’s speed on screen, whatever the zoom', () => {
    // Zoomed in twice, the same hand covers half as much page.
    const page = settled(draw(across, { speed: 0.4, scale: 2 }).widths);
    expect(Math.abs(page - 14)).toBeLessThan(0.8);
  });

  it('leaves a dot for a tap, never thinner than a pixel', () => {
    const tap = (size: number) => {
      const ink = startInk({ tool: 'pen', color: '#000000', size }, 40, 40, 0);
      return ink.end(40, 40, 90);
    };
    expect(tap(19)).toMatchObject({ points: [40, 40], widths: [7.13], size: 7.13 });
    expect(tap(2.5)).toMatchObject({ widths: [1], size: 1 });
  });

  it('shows the line drawn out to the pointer before the spring gets there', () => {
    const ink = startInk({ tool: 'pen', color: '#000000', size: 19 }, 60, 200, 0);
    for (let i = 1; i <= 20; i++) ink.move(60 + i * 24, 200, i * 8);
    const shown = ink.shown();
    expect(shown.points.at(-2)).toBeCloseTo(540, 0);
    expect(shown.widths).toHaveLength(shown.points.length / 2);
    // Looking does not draw: the next look starts from the same ink.
    expect(ink.shown()).toEqual(shown);
  });

  it('goes on inking however long the hand stays down', () => {
    const ink = startInk({ tool: 'marker', color: '#000000', size: 4 }, 0, 0, 0);
    // Down the page in sweeps, by a mouse that reports a thousand times a second.
    const reports = LIMITS.drawingPointsPerStrokeMax * 2.5;
    const at = (i: number): [number, number] => [400 - 400 * Math.cos(i / 200), i / 20];
    for (let i = 1; i < reports; i++) ink.move(...at(i), i);
    const { points } = ink.end(...at(reports), reports);
    expect(points.length).toBeLessThanOrEqual(LIMITS.drawingPointsPerStrokeMax * 2);
    expect(points.at(-1)).toBeCloseTo(reports / 20, 0);
    // Thinned out twice by now, but no stretch of it is missing.
    const downs = points.filter((_, i) => i % 2 === 1);
    expect(Math.max(...downs.map((y, i) => y - (downs[i - 1] ?? 0)))).toBeLessThan(3);
  });

  it('survives a long pause and never outgrows what the API accepts', () => {
    const ink = startInk({ tool: 'pen', color: '#000000', size: 19 }, 60, 200, 0);
    ink.move(61, 200, 3_600_000);
    for (let i = 0; i < LIMITS.drawingPointsPerStrokeMax * 1.2; i++) {
      ink.move(60 + ((i * 9) % 900), 200, 3_600_000 + i * 6);
    }
    const s = ink.end(60, 200, 3_700_000);
    expect(s.points.length).toBeLessThanOrEqual(LIMITS.drawingPointsPerStrokeMax * 2);
    expect(s.widths?.length).toBe(s.points.length / 2);
    expect(s.points.every(Number.isFinite)).toBe(true);
  });
});
