import type { DrawingStroke } from '@openkeep/shared';
import { translateStroke } from './drawing.js';

/** One step of a page's undo history. It holds the page's own strokes, not copies of them. */
export type UndoOp =
  | { kind: 'add'; stroke: DrawingStroke }
  | { kind: 'erase'; entries: { index: number; stroke: DrawingStroke }[] }
  | { kind: 'move'; strokes: DrawingStroke[]; dx: number; dy: number }
  | { kind: 'clear'; strokes: DrawingStroke[] };

/** Takes a step back, on the page's strokes themselves. */
export function takeBack(strokes: DrawingStroke[], op: UndoOp) {
  if (op.kind === 'add') {
    const at = strokes.lastIndexOf(op.stroke);
    if (at >= 0) strokes.splice(at, 1);
  } else if (op.kind === 'erase') {
    // Each left the page as it was then, so the last to go is the first back.
    for (const { index, stroke } of op.entries.toReversed()) strokes.splice(index, 0, stroke);
  } else if (op.kind === 'move') {
    for (const s of op.strokes) translateStroke(s, -op.dx, -op.dy);
  } else {
    strokes.push(...op.strokes);
  }
}

/** Takes a step again. */
export function doAgain(strokes: DrawingStroke[], op: UndoOp) {
  if (op.kind === 'add') {
    strokes.push(op.stroke);
  } else if (op.kind === 'erase') {
    for (const { stroke } of op.entries) {
      const at = strokes.indexOf(stroke);
      if (at >= 0) strokes.splice(at, 1);
    }
  } else if (op.kind === 'move') {
    for (const s of op.strokes) translateStroke(s, op.dx, op.dy);
  } else {
    strokes.length = 0;
  }
}
