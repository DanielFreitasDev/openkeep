/**
 * Pure masonry layout: Keep's flow — items in ORDER, each placed into the
 * currently-shortest column (leftmost on ties). No DOM here (unit-tested).
 */

export const CARD_W = 240;
export const GUTTER = 16;

export interface MasonryItem {
  id: string;
  height: number;
}

export interface MasonryRect {
  x: number;
  y: number;
}

export interface MasonryLayout {
  rects: Map<string, MasonryRect>;
  containerHeight: number;
  /**
   * Each column's height, trailing gutter included — the y a card appended to
   * that column would take. The drag preview needs that free slot to promise a
   * drop position the flow can actually deliver.
   */
  colHeights: number[];
}

export function layoutMasonry(
  items: MasonryItem[],
  cols: number,
  cardW: number = CARD_W,
  gutter: number = GUTTER,
): MasonryLayout {
  const colCount = Math.max(1, cols);
  const colHeights = new Array<number>(colCount).fill(0);
  const rects = new Map<string, MasonryRect>();

  for (const item of items) {
    let col = 0;
    for (let c = 1; c < colCount; c++) {
      if (colHeights[c]! < colHeights[col]!) col = c;
    }
    rects.set(item.id, { x: col * (cardW + gutter), y: colHeights[col]! });
    colHeights[col]! += item.height + gutter;
  }

  const tallest = Math.max(0, ...colHeights);
  return { rects, containerHeight: tallest > 0 ? tallest - gutter : 0, colHeights };
}

/**
 * Keep's column fit, measured on keep.google.com across 390–1920px: over the
 * full content width (no side padding), floor((w − gutter) / (cardW + gutter)),
 * min 1 — so Keep's grid gains a column 16px later than a gutter-only fit.
 */
export function columnsForWidth(
  width: number,
  cardW: number = CARD_W,
  gutter: number = GUTTER,
): number {
  return Math.max(1, Math.floor((width - gutter) / (cardW + gutter)));
}

/** How a section lays its cards out: Keep web, Keep web below 600px, or the phone layer. */
export type GridLayout = 'desktop' | 'compact' | 'phone';

export interface GridMetrics {
  cols: number;
  cardW: number;
  gutter: number;
}

/**
 * Columns and card width for a section `width` wide (0 before it is measured).
 * Keep web keeps fixed 240px columns down to one, and below 600px that one
 * column runs the page's width with 8px between cards; its list view is one
 * column up to 600px. The
 * phone layer (an OpenKeep extra) is the Keep app's 2-up grid with a 12px
 * gutter, its list one full-width column.
 */
export function gridMetrics(width: number, view: 'grid' | 'list', layout: GridLayout): GridMetrics {
  const measured = width > 0;
  if (layout === 'phone' && measured && width <= 600) {
    const gutter = 12;
    return view === 'list'
      ? { cols: 1, cardW: width, gutter }
      : { cols: 2, cardW: Math.floor((width - gutter) / 2), gutter };
  }
  if (layout === 'compact') return { cols: 1, cardW: measured ? width : CARD_W, gutter: 8 };
  return view === 'list'
    ? { cols: 1, cardW: Math.min(600, width), gutter: GUTTER }
    : { cols: columnsForWidth(width), cardW: CARD_W, gutter: GUTTER };
}

/** Total grid width for centering. */
export function gridWidth(cols: number, cardW: number = CARD_W, gutter: number = GUTTER): number {
  return cols * cardW + (cols - 1) * gutter;
}

/** Who places a section's cards: the browser's `grid-lanes`, or `layoutMasonry`. */
export type MasonryEngine = 'native' | 'js';

/**
 * Native masonry is a progressive enhancement, and only where it can do the
 * whole job: the browser must support `display: grid-lanes`, every card must be
 * in the DOM (a virtualized section mounts only the cards near the viewport,
 * which the flow would pack together), the section must be measured (columns
 * come from its width), and no drag may be running (its preview positions cards
 * where the flow would not).
 */
export function masonryEngine({
  nativeSupported,
  virtualized,
  dragging,
  measured,
}: {
  nativeSupported: boolean;
  virtualized: boolean;
  dragging: boolean;
  measured: boolean;
}): MasonryEngine {
  return nativeSupported && !virtualized && !dragging && measured ? 'native' : 'js';
}
