import type { DrawingStroke } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import { doAgain, takeBack, type UndoOp } from './drawing-history.js';

const stroke = (x: number): DrawingStroke => ({
  tool: 'pen',
  color: '#000000',
  size: 4,
  points: [x, 0, x + 10, 0],
});
const at = (strokes: DrawingStroke[]) => strokes.map((s) => s.points[0]);

/** Takes `op` back and does it again, and says where the strokes are each time. */
function backAndForth(strokes: DrawingStroke[], op: UndoOp) {
  takeBack(strokes, op);
  const back = at(strokes);
  doAgain(strokes, op);
  return { back, forth: at(strokes) };
}

describe('the undo history of a drawing', () => {
  it('takes a stroke off and puts it back', () => {
    const [a, b] = [stroke(1), stroke(2)];
    expect(backAndForth([a, b], { kind: 'add', stroke: b })).toEqual({ back: [1], forth: [1, 2] });
  });

  it('puts erased strokes back in their places, under the ones drawn over them', () => {
    const [a, b, c] = [stroke(1), stroke(2), stroke(3)];
    // As the eraser lists them: from the top down.
    const entries = [
      { index: 2, stroke: c },
      { index: 0, stroke: a },
    ];
    expect(backAndForth([b], { kind: 'erase', entries })).toEqual({ back: [1, 2, 3], forth: [2] });
  });

  it('keeps their order when the eraser met them from the bottom up', () => {
    const [a, b, c] = [stroke(1), stroke(2), stroke(3)];
    // The first one gone, the second is the first.
    const entries = [
      { index: 0, stroke: a },
      { index: 0, stroke: b },
    ];
    expect(backAndForth([c], { kind: 'erase', entries })).toEqual({ back: [1, 2, 3], forth: [3] });
  });

  it('moves a selection there and back', () => {
    const [a, b] = [stroke(1), stroke(20)];
    const op: UndoOp = { kind: 'move', strokes: [b], dx: 7, dy: 0 };
    expect(backAndForth([a, b], op)).toEqual({ back: [1, 13], forth: [1, 20] });
  });

  it('fills a cleared page and clears it again', () => {
    const op: UndoOp = { kind: 'clear', strokes: [stroke(1), stroke(2)] };
    expect(backAndForth([], op)).toEqual({ back: [1, 2], forth: [] });
    expect(op.strokes).toHaveLength(2);
  });
});
