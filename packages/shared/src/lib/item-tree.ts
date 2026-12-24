/** What a rule about parents and sub-items needs to know of an item. */
export interface TreeItem {
  id: string;
  indent: number;
  checked: boolean;
}

/**
 * The items that change together with one that is ticked or opened, as in
 * Keep: a parent takes its sub-items along, and a sub-item opened again opens
 * its parent, which is not done while something under it is left to do.
 *
 * `items` is the whole list in its order; the answer leaves out the item
 * itself and the ones that already agree.
 */
export function tickedAlong<T extends TreeItem>(
  items: readonly T[],
  id: string,
  checked: boolean,
): T[] {
  const at = items.findIndex((i) => i.id === id);
  const item = items[at];
  if (!item) return [];
  if (item.indent === 1) {
    if (checked) return [];
    const parent = items.slice(0, at).findLast((i) => i.indent === 0);
    return parent?.checked ? [parent] : [];
  }
  const along: T[] = [];
  for (const child of items.slice(at + 1)) {
    if (child.indent !== 1) break;
    if (child.checked !== checked) along.push(child);
  }
  return along;
}
