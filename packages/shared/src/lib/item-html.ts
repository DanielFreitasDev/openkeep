/**
 * The rich form of a checklist item (COMP-02, DECISIONS #71).
 *
 * Keep lets a list item carry what a text note's paragraph carries: a block
 * format for the whole item (Heading 1, Heading 2 or Normal text) and inline
 * bold, italic and underline on any part of it. An item is ONE block, so the
 * model is deliberately small:
 *
 * - `text` stays the plain projection (search, MCP, webhooks, old clients);
 * - `html` is `''` for a plain Normal item — every item that existed before
 *   rich items, and most items after — or exactly one `<p>`, `<h1>` or `<h2>`
 *   holding text and `<strong>`/`<em>`/`<u>`, in a canonical shape.
 *
 * Canonical means two items that read the same have the same string: runs of
 * equal marks are merged and always nested strong > em > u. That is what lets
 * the editor, the remote merge, undo and the no-op save filter compare items
 * with `===`, and what makes the server's output independent of how a browser
 * happened to wrap the marks.
 *
 * The html is never trusted: the server sanitizes it, then rebuilds it from
 * the runs below, so what is stored is always something this module wrote.
 */

import { escapeHtml, tokenizeHtml } from './html-tokens.js';
import { htmlToPlainText } from './text.js';

export type ItemBlock = 'p' | 'h1' | 'h2';
export type ItemMark = 'b' | 'i' | 'u';

/** A stretch of text with one set of marks. */
export interface ItemRun {
  text: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
}

export interface RichItem {
  block: ItemBlock;
  runs: ItemRun[];
}

/** Item fields as every caller has them: the plain projection plus the rich form. */
export interface ItemContent {
  text: string;
  /** `''` = a plain Normal item whose content is `text`. */
  html?: string | undefined;
}

const MARK_TAGS: Record<string, ItemMark> = { strong: 'b', b: 'b', em: 'i', i: 'i', u: 'u' };
const BLOCK_OF: Record<string, ItemBlock> = { h1: 'h1', h2: 'h2' };
const BLOCK_TAGS = new Set(['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote']);

const NBSP = /\u00a0/g;

function sameMarks(a: ItemRun, b: ItemRun): boolean {
  return !!a.b === !!b.b && !!a.i === !!b.i && !!a.u === !!b.u;
}

function runOf(text: string, marks: Pick<ItemRun, ItemMark>): ItemRun {
  const run: ItemRun = { text };
  if (marks.b) run.b = true;
  if (marks.i) run.i = true;
  if (marks.u) run.u = true;
  return run;
}

/** Merges neighbours with the same marks and drops empty runs. */
export function normalizeRuns(runs: readonly ItemRun[]): ItemRun[] {
  const out: ItemRun[] = [];
  for (const run of runs) {
    if (run.text === '') continue;
    const last = out.at(-1);
    if (last && sameMarks(last, run)) last.text += run.text;
    else out.push(runOf(run.text, run));
  }
  return out;
}

/**
 * Item html → block + runs. Tolerant on purpose (it also reads what a browser
 * or another app produced): `<b>`/`<i>` count as bold/italic, unknown tags
 * are unwrapped, a second block joins the first with a space, and `<br>` (the
 * placeholder an emptied contenteditable leaves behind) is dropped.
 */
export function parseItemHtml(html: string): RichItem {
  let block: ItemBlock | null = null;
  const depth: Record<ItemMark, number> = { b: 0, i: 0, u: 0 };
  const runs: ItemRun[] = [];
  let blocksSeen = 0;
  for (const token of tokenizeHtml(html)) {
    if (token.kind === 'text') {
      const text = token.text.replace(NBSP, ' ');
      if (text !== '') runs.push(runOf(text, { b: depth.b > 0, i: depth.i > 0, u: depth.u > 0 }));
      continue;
    }
    const mark = MARK_TAGS[token.tag];
    if (mark) {
      depth[mark] = Math.max(0, depth[mark] + (token.kind === 'open' ? 1 : -1));
      continue;
    }
    if (token.kind === 'open' && BLOCK_TAGS.has(token.tag)) {
      if (block === null) block = BLOCK_OF[token.tag] ?? 'p';
      // A second paragraph is not something an item can hold: keep its words.
      if (blocksSeen > 0 && runs.length > 0) runs.push({ text: ' ' });
      blocksSeen++;
    }
  }
  return { block: block ?? 'p', runs: normalizeRuns(runs) };
}

function wrapRun(run: ItemRun): string {
  let html = escapeHtml(run.text);
  if (run.u) html = `<u>${html}</u>`;
  if (run.i) html = `<em>${html}</em>`;
  if (run.b) html = `<strong>${html}</strong>`;
  return html;
}

/** The runs as inline html (no block): what an item's editable field holds. */
export function runsToInlineHtml(runs: readonly ItemRun[]): string {
  return normalizeRuns(runs).map(wrapRun).join('');
}

/** Canonical html for an item; `''` when it is plain Normal text. */
export function renderItemHtml(item: RichItem): string {
  const runs = normalizeRuns(item.runs);
  const plain = item.block === 'p' && runs.every((r) => !r.b && !r.i && !r.u);
  if (plain) return '';
  return `<${item.block}>${runs.map(wrapRun).join('')}</${item.block}>`;
}

export function itemRunsText(runs: readonly ItemRun[]): string {
  return runs.map((r) => r.text).join('');
}

/** The item as block + runs, from whichever form it carries. */
export function richItemOf(item: ItemContent): RichItem {
  if (!item.html) return { block: 'p', runs: normalizeRuns([{ text: item.text }]) };
  return parseItemHtml(item.html);
}

/** Item html → its plain projection (the `text` column). */
export function itemHtmlToText(html: string): string {
  return itemRunsText(parseItemHtml(html).runs);
}

/** Re-renders any item html into the canonical shape (`''` when plain). */
export function canonicalItemHtml(html: string): string {
  return html === '' ? '' : renderItemHtml(parseItemHtml(html));
}

/** Item → the html a card or a print shows: always one block. */
export function itemDisplayHtml(item: ItemContent): string {
  return item.html ? item.html : `<p>${escapeHtml(item.text)}</p>`;
}

/** Both forms of an item, from block + runs. */
export function itemFields(item: RichItem): { text: string; html: string } {
  return { text: itemRunsText(item.runs), html: renderItemHtml(item) };
}

/**
 * A plain-text write (the MCP, an old client, anything that only knows
 * `text`) on an item that may be formatted. The block format describes the
 * whole item, so it survives; inline marks were tied to character offsets the
 * new text no longer has, so they go.
 */
export function retextItem(item: ItemContent, text: string): { text: string; html: string } {
  if (text === item.text) return { text, html: item.html ?? '' };
  const { block } = richItemOf(item);
  return itemFields({ block, runs: [{ text }] });
}

// ---------------------------------------------------------------- editing

/** Splits runs at a character offset. */
function cutRuns(runs: readonly ItemRun[], offset: number): [ItemRun[], ItemRun[]] {
  const left: ItemRun[] = [];
  const right: ItemRun[] = [];
  let at = 0;
  for (const run of runs) {
    const end = at + run.text.length;
    if (end <= offset) left.push(run);
    else if (at >= offset) right.push(run);
    else {
      left.push(runOf(run.text.slice(0, offset - at), run));
      right.push(runOf(run.text.slice(offset - at), run));
    }
    at = end;
  }
  return [normalizeRuns(left), normalizeRuns(right)];
}

/**
 * Enter inside an item. Both halves keep their marks (Keep: "delta |italic"
 * gives two italic items). The block stays on both halves, except that Enter
 * at the END of an item starts a Normal one — Keep's rule for headings, and
 * what a new empty item is anyway.
 */
export function splitItem(item: RichItem, offset: number): [RichItem, RichItem] {
  const length = itemRunsText(item.runs).length;
  const [left, right] = cutRuns(item.runs, Math.max(0, Math.min(offset, length)));
  const atEnd = offset >= length && length > 0;
  return [
    { block: item.block, runs: left },
    { block: atEnd ? 'p' : item.block, runs: right },
  ];
}

/** The item with [start, end) taken out (Enter over a selection replaces it). */
export function deleteItemRange(item: RichItem, start: number, end: number): RichItem {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  if (from === to) return item;
  const [head, rest] = cutRuns(item.runs, from);
  const tail = cutRuns(rest, to - from)[1];
  return { block: item.block, runs: normalizeRuns([...head, ...tail]) };
}

/** Backspace at the start of an item: its runs join the previous one, which keeps its block. */
export function joinItems(prev: RichItem, next: RichItem): RichItem {
  return { block: prev.block, runs: normalizeRuns([...prev.runs, ...next.runs]) };
}

/** Applies `fn` to the marks of every character in [start, end). */
function mapRange(
  runs: readonly ItemRun[],
  start: number,
  end: number,
  fn: (run: ItemRun) => ItemRun,
): ItemRun[] {
  const [head, rest] = cutRuns(runs, start);
  const [middle, tail] = cutRuns(rest, end - start);
  return normalizeRuns([...head, ...middle.map(fn), ...tail]);
}

/** Every character of [start, end) carries `mark`; a caret reads the character before it. */
export function markActive(item: RichItem, start: number, end: number, mark: ItemMark): boolean {
  const text = itemRunsText(item.runs);
  if (text === '') return false;
  let from = Math.min(start, end);
  let to = Math.max(start, end);
  if (from === to) {
    from = Math.max(0, from - 1);
    to = Math.min(text.length, from + 1);
  }
  let at = 0;
  let covered = false;
  for (const run of item.runs) {
    const runEnd = at + run.text.length;
    if (runEnd > from && at < to) {
      if (!run[mark]) return false;
      covered = true;
    }
    at = runEnd;
  }
  return covered;
}

/**
 * Bold/italic/underline on a selection: on for all of it unless all of it
 * already has the mark, in which case off (Keep: Ctrl+B on a bold item
 * removes the bold). A collapsed selection changes nothing here — the editor
 * handles a caret with the browser's typing style instead.
 */
export function toggleItemMark(
  item: RichItem,
  start: number,
  end: number,
  mark: ItemMark,
): RichItem {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  if (from === to) return item;
  const on = !markActive(item, from, to, mark);
  return {
    block: item.block,
    runs: mapRange(item.runs, from, to, (run) => runOf(run.text, { ...run, [mark]: on })),
  };
}

export function setItemBlock(item: RichItem, block: ItemBlock): RichItem {
  return { block, runs: item.runs };
}

/**
 * Keep's "Clear formatting" (Ctrl+\): back to Normal text, and the marks go
 * from the selection — from the whole item when nothing is selected, since a
 * caret alone has no characters to clear.
 */
export function clearItemFormatting(item: RichItem, start: number, end: number): RichItem {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  const plain = (run: ItemRun) => ({ text: run.text });
  return {
    block: 'p',
    runs:
      from === to
        ? normalizeRuns(item.runs.map(plain))
        : mapRange(item.runs, from, to, (run) => runOf(run.text, {})),
  };
}

// ------------------------------------------------------------ conversions

/** One checklist item as the conversions read it. */
export interface ConvertibleItem extends ItemContent {
  checked: boolean;
  indent: 0 | 1;
}

/**
 * Items → a text note's body (Keep's "Hide checkboxes"): one paragraph or
 * heading per item, its marks intact; the check state and the indent are not
 * something a paragraph can hold, so they go. Empty items are dropped.
 */
export function itemsToBodyHtml(items: readonly ItemContent[]): string {
  return items
    .filter((item) => item.text !== '')
    .map((item) => itemDisplayHtml(item))
    .join('');
}

/**
 * Items → a bullet list in the body (the OpenKeep extra, which keeps the
 * structure Keep's conversion drops). A list item holds inline content, so a
 * heading item arrives as its text with its marks.
 */
export function itemsToBulletHtml(items: readonly ConvertibleItem[]): string {
  const written = items.filter((item) => item.text !== '');
  if (written.length === 0) return '';
  let html = '<ul>';
  let itemOpen = false;
  let childOpen = false;
  for (const item of written) {
    // Tight list items, the shape the markdown renderer gives `- a`.
    const line = runsToInlineHtml(richItemOf(item).runs);
    if (item.indent === 1 && itemOpen) {
      if (!childOpen) html += '<ul>';
      childOpen = true;
      html += `<li>${line}</li>`;
      continue;
    }
    if (childOpen) html += '</ul>';
    childOpen = false;
    if (itemOpen) html += '</li>';
    html += `<li>${line}`;
    itemOpen = true;
  }
  if (childOpen) html += '</ul>';
  if (itemOpen) html += '</li>';
  return `${html}</ul>`;
}

const MARKER_RE = /^(\s*)(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const BOX_RE = /^\[([ xX])\][ \t]*/;

/** Drops the first `n` characters from runs (a typed `- ` or `[x] ` marker). */
function dropPrefix(runs: readonly ItemRun[], n: number): ItemRun[] {
  return cutRuns(runs, n)[1];
}

/**
 * A text note's body → checklist items (Keep's "Show checkboxes"): every
 * paragraph or heading becomes an item with its marks, all unchecked, no
 * indent. Lines a paragraph breaks with `<br>` are items of their own.
 *
 * Markdown lists convert marker for marker, as they always did: a nested
 * bullet is an indented item, a `[x]` box a ticked one — whether the list is
 * real html or markers typed as text.
 */
export function bodyHtmlToItems(
  html: string,
  maxText = Number.POSITIVE_INFINITY,
): (ConvertibleItem & { html: string })[] {
  const out: (ConvertibleItem & { html: string })[] = [];
  const depth: Record<ItemMark, number> = { b: 0, i: 0, u: 0 };
  let listDepth = 0;
  let cellIndex = 0;
  let inCell = false;
  let block: ItemBlock = 'p';
  let runs: ItemRun[] = [];
  let pre = 0;

  const flush = () => {
    let line = normalizeRuns(runs);
    runs = [];
    let text = itemRunsText(line);
    if (text.trim() === '') return;
    let indent: 0 | 1 = listDepth > 1 ? 1 : 0;
    let checked = false;
    if (listDepth === 0 && pre === 0) {
      // Markers typed as text: "- milk", "  - eggs", "1. bread". Anything
      // else is kept as written, leading spaces included (Keep does too).
      const marker = MARKER_RE.exec(text);
      if (marker) {
        indent = Math.min(1, Math.floor((marker[1] ?? '').length / 2)) as 0 | 1;
        line = dropPrefix(line, marker[0].length);
        text = itemRunsText(line);
      }
    }
    const box = BOX_RE.exec(text);
    if (box) {
      checked = (box[1] ?? ' ').toLowerCase() === 'x';
      line = dropPrefix(line, box[0].length);
      text = itemRunsText(line);
    }
    if (text.length > maxText) line = cutRuns(line, maxText)[0];
    const rich: RichItem = { block: listDepth > 0 || pre > 0 ? 'p' : block, runs: line };
    out.push({ ...itemFields(rich), checked, indent });
  };

  for (const token of tokenizeHtml(html)) {
    if (token.kind === 'text') {
      const text = token.text.replace(NBSP, ' ');
      const marks = { b: depth.b > 0, i: depth.i > 0, u: depth.u > 0 };
      if (pre > 0) {
        // Code keeps its lines: each one is an item.
        const lines = text.split('\n');
        lines.forEach((part, index) => {
          if (index > 0) flush();
          if (part !== '') runs.push(runOf(part, {}));
        });
        continue;
      }
      if (text !== '') runs.push(runOf(text, marks));
      continue;
    }
    const { tag } = token;
    const mark = MARK_TAGS[tag];
    if (mark) {
      depth[mark] = Math.max(0, depth[mark] + (token.kind === 'open' ? 1 : -1));
      continue;
    }
    if (token.kind === 'open') {
      if (tag === 'br') flush();
      else if (tag === 'ul' || tag === 'ol') {
        flush();
        listDepth++;
      } else if (tag === 'pre') {
        flush();
        pre++;
      } else if (tag === 'tr') {
        flush();
        cellIndex = 0;
      } else if (tag === 'th' || tag === 'td') {
        if (cellIndex > 0) runs.push({ text: ' | ' });
        cellIndex++;
        inCell = true;
      } else if (tag === 'h1' || tag === 'h2' || tag === 'p' || /^h[3-6]$/.test(tag)) {
        if (!inCell) flush();
        block = BLOCK_OF[tag] ?? 'p';
      } else if (tag === 'li') flush();
      continue;
    }
    // Closing tags.
    if (tag === 'ul' || tag === 'ol') {
      flush();
      listDepth = Math.max(0, listDepth - 1);
    } else if (tag === 'pre') {
      flush();
      pre = Math.max(0, pre - 1);
    } else if (tag === 'th' || tag === 'td') {
      inCell = false;
    } else if (tag === 'tr') {
      flush();
    } else if (!inCell && (BLOCK_TAGS.has(tag) || tag === 'hr')) {
      flush();
      block = 'p';
    }
  }
  flush();
  return out;
}

// ------------------------------------------------------------ mixed notes

/**
 * A body with no text in it. `<p></p>` counts: an editor bug once wrote it
 * over list bodies, so a list may carry one without ever having had text.
 * A divider is something the user put there, so it does not.
 */
export function isBlankBody(html: string): boolean {
  if (/<hr\s*\/?>/i.test(html)) return false;
  return htmlToPlainText(html).trim() === '';
}

/**
 * Text and a checklist in one note (R13, DECISIONS #72): a list whose body
 * has text. The body is "the text above the checklist"; every other list's
 * body is empty, so no stored note changes meaning.
 */
export function isMixedNote(note: { type: string; bodyHtml: string }): boolean {
  return note.type === 'list' && !isBlankBody(note.bodyHtml);
}
