/**
 * How Keep lays out a note's pictures (MATRIX CARD-14), measured on
 * keep.google.com (2026-12-22) on cards, 238px wide inside, and in the open
 * note, 598px: every picture keeps its proportions, and each row is as tall as
 * it takes for its pictures to fill the width.
 */

/** A card shows this many pictures and says nothing of the rest; the open note shows them all. */
export const CARD_PICTURES = 6;
/** Between pictures and between rows, as a share of the width. */
const GAP = 0.006;
/** A card never draws a picture flatter than 5:1 nor taller than 1:5; the open note does. */
const CARD_ASPECT_LIMIT = 5;

/** A picture's place, as shares of the collage's width. */
export interface CollageBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Rows of three, the first one taking the odd ones out: 4 is 1 + 3, 5 is 2 + 3, 8 is 2 + 3 + 3. */
function rowsOf(aspects: readonly number[]): number[][] {
  const rows: number[][] = [];
  for (let end = aspects.length; end > 0; end -= 3)
    rows.unshift(aspects.slice(Math.max(0, end - 3), end));
  return rows;
}

/** Where each picture goes, given its width over its height, and how tall it all comes out. */
export function collageLayout(aspects: readonly number[]): { boxes: CollageBox[]; height: number } {
  const boxes: CollageBox[] = [];
  let y = 0;
  for (const row of rowsOf(aspects)) {
    if (boxes.length > 0) y += GAP;
    const height = (1 - GAP * (row.length - 1)) / row.reduce((sum, aspect) => sum + aspect, 0);
    let x = 0;
    for (const aspect of row) {
      boxes.push({ x, y, width: height * aspect, height });
      x += height * aspect + GAP;
    }
    y += height;
  }
  return { boxes, height: y };
}

/** The pictures of a card: the first six, each kept within 5:1 either way. */
export const cardAspects = (aspects: readonly number[]): number[] =>
  aspects
    .slice(0, CARD_PICTURES)
    .map((aspect) => Math.min(CARD_ASPECT_LIMIT, Math.max(1 / CARD_ASPECT_LIMIT, aspect)));
