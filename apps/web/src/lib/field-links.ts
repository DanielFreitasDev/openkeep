import { findLinks } from '@openkeep/shared';
import { RELINK_MS } from './body-links.js';
import type { CardLinks } from './card-html.js';
import { textRange } from './item-dom.js';

/** The highlight's name in the styles (`::highlight`). */
const NAME = 'note-link';

/**
 * Colours the addresses and `#labels` of the items under `root` as links. An
 * item is a field somebody types in, so its words are painted over where they
 * are, with nothing added to the page; a browser that cannot do it shows them
 * plain. Returns what stops it.
 */
export function paintFieldLinks(root: HTMLElement, labels: CardLinks['labels']): () => void {
  if (typeof Highlight === 'undefined' || !CSS.highlights) return () => undefined;
  const highlight = CSS.highlights.get(NAME) ?? new Highlight();
  CSS.highlights.set(NAME, highlight);
  let painted: Range[] = [];
  let timer: number | undefined;

  const clear = () => {
    for (const range of painted) highlight.delete(range);
    painted = [];
  };
  const paint = () => {
    clear();
    for (const field of root.querySelectorAll<HTMLElement>('.list-item-text')) {
      for (const { from, to } of findLinks(field.textContent, labels)) {
        painted.push(textRange(field, from, to));
      }
    }
    for (const range of painted) highlight.add(range);
  };
  const observer = new MutationObserver(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(paint, RELINK_MS);
  });

  paint();
  observer.observe(root, { childList: true, characterData: true, subtree: true });
  return () => {
    observer.disconnect();
    window.clearTimeout(timer);
    clear();
  };
}
