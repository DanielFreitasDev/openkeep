/** Anything a drag reorders: rows are identified by their local key. */
export interface Keyed {
  key: string;
}

/**
 * The slot a lifted row is over, as an index into the rows left in the list:
 * after every one whose middle its top edge has passed (Keep). `top` is
 * counted from the top of the first of them.
 */
export function slotUnder(top: number, heights: readonly number[]): number {
  let y = 0;
  let slot = 0;
  for (const height of heights) {
    if (top < y + height / 2) break;
    y += height;
    slot += 1;
  }
  return slot;
}

/** `items` with something put in at slot `to`. */
export function withAt<T>(items: readonly T[], to: number, item: T): T[] {
  const at = Math.max(0, Math.min(to, items.length));
  return [...items.slice(0, at), item, ...items.slice(at)];
}
