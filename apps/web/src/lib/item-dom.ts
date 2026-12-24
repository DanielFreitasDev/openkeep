import type { ItemRun } from '@openkeep/shared';
import { normalizeRuns } from '@openkeep/shared';

/**
 * The DOM side of a rich checklist item (COMP-02): reading the runs back out
 * of an item's contenteditable field, and the caret as plain-text offsets.
 *
 * The field only ever holds inline content — the block format (Heading 1,
 * Heading 2, Normal) is the row's, drawn on the field itself — so the walk
 * just collects text with the marks its ancestors give it. It reads what a
 * browser writes as well as what this app writes: `<b>`/`<i>`, and the
 * `<span style>` Chrome falls back to when un-bolding inside bold text.
 */

interface Marks {
  b: boolean;
  i: boolean;
  u: boolean;
}

function marksOf(el: HTMLElement, outer: Marks): Marks {
  const marks = { ...outer };
  const tag = el.tagName;
  if (tag === 'B' || tag === 'STRONG') marks.b = true;
  if (tag === 'I' || tag === 'EM') marks.i = true;
  if (tag === 'U') marks.u = true;
  const style = el.style;
  if (style.fontWeight) {
    const weight = Number(style.fontWeight);
    marks.b = style.fontWeight === 'bold' || style.fontWeight === 'bolder' || weight >= 600;
  }
  if (style.fontStyle) marks.i = style.fontStyle === 'italic' || style.fontStyle === 'oblique';
  const decoration = style.textDecorationLine || style.textDecoration;
  if (decoration) marks.u = decoration.includes('underline');
  return marks;
}

/** The field's content as runs (text with marks). */
export function readItemRuns(root: HTMLElement): ItemRun[] {
  const runs: ItemRun[] = [];
  const walk = (node: Node, marks: Marks) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\r?\n/g, ' ');
      if (text !== '') runs.push({ text, ...marks });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    // The placeholder `<br>` an emptied field keeps is not content.
    if (node.tagName === 'BR') return;
    const inner = node === root ? marks : marksOf(node, marks);
    for (const child of node.childNodes) walk(child, inner);
  };
  walk(root, { b: false, i: false, u: false });
  return normalizeRuns(
    runs.map((r) => ({
      text: r.text,
      ...(r.b ? { b: true } : {}),
      ...(r.i ? { i: true } : {}),
      ...(r.u ? { u: true } : {}),
    })),
  );
}

/** Plain-text offset of a DOM position inside the field. */
function offsetOf(root: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** The selection inside the field as plain-text offsets, or null when it is elsewhere. */
export function itemSelection(root: HTMLElement): { start: number; end: number } | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  return {
    start: offsetOf(root, range.startContainer, range.startOffset),
    end: offsetOf(root, range.endContainer, range.endOffset),
  };
}

/** The DOM position of a plain-text offset. */
function pointAt(root: HTMLElement, offset: number): { node: Node; offset: number } {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let left = offset;
  let last: Text | null = null;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const length = node.data.length;
    if (left <= length) return { node, offset: left };
    left -= length;
    last = node;
  }
  if (last) return { node: last, offset: last.data.length };
  return { node: root, offset: root.childNodes.length };
}

/** [start, end) of the words under `root`, wherever they are in it. */
export function textRange(root: HTMLElement, start: number, end: number): Range {
  const from = pointAt(root, start);
  const to = start === end ? from : pointAt(root, end);
  const range = root.ownerDocument.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  return range;
}

/** Selects [start, end) inside the field (a caret when they are equal). */
export function setItemSelection(root: HTMLElement, start: number, end = start): void {
  const selection = root.ownerDocument.getSelection();
  if (!selection) return;
  selection.removeAllRanges();
  selection.addRange(textRange(root, start, end));
}

/** The field's text length (what `value.length` was for the textarea). */
export function itemTextLength(root: HTMLElement): number {
  return (root.textContent ?? '').length;
}
