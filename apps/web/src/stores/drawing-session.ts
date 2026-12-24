import type { DrawingTool } from '@openkeep/shared';
import { create } from 'zustand';
import { TOOL_DEFAULTS } from '../lib/drawing.js';

/** The toolbar's tools: three that lay ink down, plus two that act on it. */
export type Tool = DrawingTool | 'eraser' | 'lasso';

export const isInkTool = (tool: Tool): tool is DrawingTool => tool !== 'eraser' && tool !== 'lasso';

interface DrawingSession {
  tool: Tool;
  looks: Record<DrawingTool, { color: string; sizeIndex: number }>;
  /** Over the whole window, or floating as a card. */
  fullscreen: boolean;
  /** What a finger does once a stylus has been used here: Keep leaves the ink to the stylus. */
  touch: 'draw' | 'pan' | null;
  tips: { space: boolean; stylus: boolean };
}

/**
 * Keep makes one drawing editor per page load, so the tool in hand, its colour,
 * the card and the touch mode are found as they were left, whichever drawing is
 * opened next, until the page is loaded again (MATRIX DRAW-08).
 */
export const useDrawingSession = create<DrawingSession>(() => ({
  tool: 'pen',
  looks: TOOL_DEFAULTS,
  fullscreen: true,
  touch: null,
  tips: { space: false, stylus: false },
}));

/** Keep gives neither of its two drawing tips within an hour of the other. */
const NEXT_TIP_MS = 60 * 60_000;
let lastTipAt = 0;

/** Puts a tip up, if its turn has come. It stays until "Got it". */
export function raiseDrawingTip(tip: keyof DrawingSession['tips']) {
  if (Date.now() - lastTipAt < NEXT_TIP_MS) return;
  lastTipAt = Date.now();
  useDrawingSession.setState(({ tips }) => ({ tips: { ...tips, [tip]: true } }));
}

export function lowerDrawingTip(tip: keyof DrawingSession['tips']) {
  useDrawingSession.setState(({ tips }) => ({ tips: { ...tips, [tip]: false } }));
}

/** The first time a stylus draws, fingers go over to moving the paper. */
export function stylusSeen() {
  if (useDrawingSession.getState().touch !== null) return;
  useDrawingSession.setState({ touch: 'pan' });
  raiseDrawingTip('stylus');
}
