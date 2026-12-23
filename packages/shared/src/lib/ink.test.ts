import { describe, expect, it } from 'vitest';
import { flatStroke, type InkPolygon } from './ink.js';

/** Inside or on the edge: every polygon is convex and wound the same way. */
function holds(polygon: InkPolygon, x: number, y: number): boolean {
  for (let i = 0; i < polygon.length; i += 2) {
    const j = (i + 2) % polygon.length;
    const [ax = 0, ay = 0] = [polygon[i], polygon[i + 1]];
    const [bx = 0, by = 0] = [polygon[j], polygon[j + 1]];
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < -1e-6) return false;
  }
  return true;
}

/** How many coats of ink a point gets: each stretch is painted once. */
const coats = (stretches: InkPolygon[][], x: number, y: number) =>
  stretches.filter((stretch) => stretch.some((polygon) => holds(polygon, x, y))).length;

/** A path through these corners, a point every few px, as the editor draws it. */
function walk(...corners: [number, number][]): number[] {
  const points: number[] = [...(corners[0] ?? [])];
  for (let c = 1; c < corners.length; c++) {
    const [fx = 0, fy = 0] = corners[c - 1] ?? [];
    const [tx = 0, ty = 0] = corners[c] ?? [];
    const steps = Math.ceil(Math.hypot(tx - fx, ty - fy) / 6);
    for (let i = 1; i <= steps; i++) {
      points.push(fx + ((tx - fx) * i) / steps, fy + ((ty - fy) * i) / steps);
    }
  }
  return points;
}

describe('flatStroke', () => {
  it('has square ends that reach half the width past the path', () => {
    const line = flatStroke(walk([50, 40], [150, 40]), 20);
    expect(coats(line, 41, 31)).toBe(1);
    expect(coats(line, 159, 49)).toBe(1);
    expect(coats(line, 39, 40)).toBe(0);
    expect(coats(line, 161, 40)).toBe(0);
    expect(coats(line, 100, 29)).toBe(0);
  });

  it('is a square for a lone point, and nothing for none', () => {
    const dot = flatStroke([60, 60], 20);
    expect(coats(dot, 51, 51)).toBe(1);
    expect(coats(dot, 69, 69)).toBe(1);
    expect(coats(dot, 71, 60)).toBe(0);
    expect(flatStroke([], 20)).toEqual([]);
    // A press that trembled in place is still a tap.
    expect(coats(flatStroke([60, 60, 60, 60, 60, 60], 20), 51, 51)).toBe(1);
  });

  it('gets a second coat only where it really crosses itself', () => {
    // A loop: right, down, left, and up through the first side.
    const loop = flatStroke(walk([40, 60], [200, 60], [200, 160], [120, 160], [120, 20]), 20);
    expect(coats(loop, 120, 60)).toBe(2);
    expect(coats(loop, 80, 60)).toBe(1);
    expect(coats(loop, 160, 60)).toBe(1);
    expect(coats(loop, 120, 110)).toBe(1);
  });

  it('paints a sharp corner once, with its outside rounded', () => {
    const corner = flatStroke(walk([40, 60], [140, 60], [140, 160]), 20);
    // The inside of the elbow, where both arms lie.
    expect(coats(corner, 134, 66)).toBe(1);
    expect(coats(corner, 146, 54)).toBe(1);
    // The far tip of a square elbow is outside a rounded one.
    expect(coats(corner, 149.5, 50.5)).toBe(0);
  });

  it('paints a corner once however unevenly it is drawn', () => {
    // The wobble makes its turns add up to far more than the corner they make.
    const wobble: [number, number][] = [
      [140, 60],
      [144, 66],
      [138, 74],
      [142, 82],
    ];
    const corner = flatStroke(walk([40, 60], ...wobble, [140, 160]), 20);
    for (let x = 122; x <= 146; x += 2) {
      for (let y = 54; y <= 78; y += 2) expect(coats(corner, x, y)).toBeLessThanOrEqual(1);
    }
    expect(coats(corner, 134, 66)).toBe(1);
  });

  it('starts the second coat of a sharp bend where Keep does, past its point', () => {
    // 40px wide, 110px each way. On keep.google.com nothing of a 130° bend is
    // darker, and the way back from one of 160° is from 41px on.
    const bend = (degrees: number, between: (...corners: [number, number][]) => number[]) => {
      const [dx, dy] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      const ink = flatStroke(between([60, 130], [170, 130], [170 + 110 * dx, 130 + 110 * dy]), 40);
      return (back: number, aside = 0) =>
        coats(ink, 170 + back * dx + aside * dy, 130 + back * dy - aside * dx);
    };
    const sparse = (...corners: [number, number][]) => corners.flat();
    for (const between of [walk, sparse]) {
      const blunt = bend(130, between);
      for (let back = 2; back < 104; back += 6) {
        for (const aside of [-18, -9, 0.5, 9, 18]) expect(blunt(back, aside)).toBe(1);
      }
      const sharp = bend(160, between);
      expect(sharp(37)).toBe(1);
      expect(sharp(45)).toBe(2);
    }
  });

  it('paints twice what it goes back over', () => {
    const back = flatStroke(walk([40, 60], [200, 60], [40, 60]), 20);
    expect(coats(back, 100, 60)).toBe(2);
    expect(coats(back, 180, 60)).toBe(2);
    expect(coats(back, 192, 60)).toBe(1);
  });

  it('paints a curl tighter than the tip once a lap', () => {
    const points: number[] = [];
    for (let a = 0; a <= Math.PI * 2.5; a += 0.2) {
      points.push(100 + 10 * Math.sin(a), 100 - 10 * Math.cos(a));
    }
    const curl = flatStroke(points, 30);
    // The first quarter of the lap is gone over a second time, the third is not.
    expect(coats(curl, 114, 86)).toBe(2);
    expect(coats(curl, 86, 114)).toBe(1);
  });

  it('leaves no gap and no double coat along a curve', () => {
    const points: number[] = [];
    for (let a = 0; a <= Math.PI * 1.7; a += 0.06) {
      points.push(200 + 90 * Math.cos(a), 200 + 90 * Math.sin(a));
    }
    const arc = flatStroke(points, 28);
    for (let a = 0.03; a < Math.PI * 1.7; a += 0.021) {
      for (const r of [78, 90, 102]) {
        const [x, y] = [200 + r * Math.cos(a), 200 + r * Math.sin(a)];
        // A point right on a shared edge belongs to both sides of it.
        expect(coats(arc, x, y)).toBeGreaterThanOrEqual(1);
      }
      const nudge = [a - 0.004, a + 0.004].map((at) =>
        coats(arc, 200 + 90 * Math.cos(at), 200 + 90 * Math.sin(at)),
      );
      expect(Math.min(...nudge)).toBe(1);
    }
  });
});
