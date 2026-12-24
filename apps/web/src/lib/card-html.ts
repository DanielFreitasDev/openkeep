import { escapeHtml, findLinks, type LinkLabel, type TextLink } from '@openkeep/shared';

/**
 * How much of a note its card shows, in the grid and in the list view: Keep's
 * own numbers (its script, checked on screen 2026-12-22). A card has no height
 * limit, only these.
 */
export const CARD_LIMITS = {
  grid: { title: 60, body: 400, item: 65 },
  list: { title: 175, body: 1200, item: 180 },
} as const;
export type CardLayout = keyof typeof CARD_LIMITS;

export const BODY_LINES = 14;
/** Checklist rows, open and completed together. */
export const CARD_ROWS = 10;

/**
 * Where a longer text stops: at the last space up to the limit, or at the
 * first one after it when a single word is longer. `null`: it fits.
 */
export function cutPoint(text: string, limit: number): number | null {
  if (text.length <= limit) return null;
  const flat = text.replace(/\s/g, ' ');
  const before = flat.lastIndexOf(' ', limit);
  const at = before >= 0 ? before : flat.indexOf(' ', limit);
  return at < 0 ? null : at;
}

/** A title stops one word before the one that reaches the limit. */
export function cutTitle(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const after = text.slice(limit).search(/\s/);
  const head = after < 0 ? text : text.slice(0, limit + after);
  const words = head.replace(/\s\S*$/, '');
  return words.length < text.length ? `${words}…` : text;
}

/** What turns a card's words into links: its note's labels, and where each one leads. */
export interface CardLinks {
  labels: readonly LinkLabel[];
  labelHref: (labelId: string) => string;
}

/** A place in the DOM, as a `Range` takes it. */
type Point = [node: Node, offset: number];

interface FlatText {
  /** The words, a line feed after each line. */
  text: string;
  runs: { node: Text; at: number }[];
  /** The end of each line. */
  ends: Point[];
}

const LINES = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'PRE', 'HR', 'TR']);
const GROUPS = new Set(['UL', 'OL', 'BLOCKQUOTE', 'TABLE', 'THEAD', 'TBODY', 'DIV']);

const after = (node: Node): Point => {
  const parent = node.parentNode as Node;
  return [parent, [...parent.childNodes].indexOf(node as ChildNode) + 1];
};

/**
 * Reads the note's html as lines of text. A line with nothing in it is marked
 * for the card, which draws it lower than the open note does (18px against 24).
 */
function flatten(root: DocumentFragment): FlatText {
  const flat: FlatText = { text: '', runs: [], ends: [] };
  let lineOpen = false;
  const endLine = (at: Point) => {
    flat.text += '\n';
    flat.ends.push(at);
    lineOpen = false;
  };
  const read = (parent: Node, inRow: boolean) => {
    for (const child of [...parent.childNodes]) {
      if (child instanceof Text) {
        // Between two blocks it is the markup's own spacing.
        if (child.data === '' || (GROUPS.has(parent.nodeName) && child.data.trim() === ''))
          continue;
        flat.runs.push({ node: child, at: flat.text.length });
        flat.text += child.data;
        lineOpen = true;
      } else if (child.nodeName === 'BR' && !inRow) {
        if (lineOpen) endLine(after(child));
        else {
          const blank = document.createElement('span');
          blank.className = 'blank-line';
          child.replaceWith(blank);
          endLine(after(blank));
        }
      } else if (LINES.has(child.nodeName) && !inRow) {
        const element = child as Element;
        if (lineOpen) endLine([parent, [...parent.childNodes].indexOf(child)]);
        if (element.nodeName !== 'HR' && element.textContent === '' && isOneLine(element)) {
          element.replaceChildren();
          element.className = 'blank-line';
        }
        const linesBefore = flat.ends.length;
        read(child, child.nodeName === 'TR');
        if (lineOpen || flat.ends.length === linesBefore) endLine(after(child));
      } else {
        read(child, inRow);
        // A row of a table is one line; its cells still end a word.
        if (inRow && (child.nodeName === 'TD' || child.nodeName === 'TH')) flat.text += ' ';
      }
    }
  };
  read(root, false);
  if (lineOpen) endLine([root, root.childNodes.length]);
  return flat;
}

/** Whether an element without words stands for a single line: no block in it, one break at most. */
function isOneLine(element: Element): boolean {
  return element.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, hr, table').length === 0
    ? element.querySelectorAll('br').length <= 1
    : false;
}

function removeFrom(root: DocumentFragment, [node, offset]: Point): void {
  const range = document.createRange();
  range.setStart(node, offset);
  range.setEnd(root, root.childNodes.length);
  range.deleteContents();
}

/** Keeps the first lines and the first characters, whichever come first, and says so with a "…". */
function cut(root: DocumentFragment, flat: FlatText, limit: number, lines: number): string {
  let { text } = flat;
  const lastLine = flat.ends[lines - 1];
  const tooManyLines = lastLine !== undefined && flat.ends.length > lines;
  if (tooManyLines) {
    removeFrom(root, lastLine);
    text = `${text.split('\n').slice(0, lines).join('\n')}\n`;
  }
  // The last line feed is no character of the note.
  const at = cutPoint(text.slice(0, -1), limit);
  if (at !== null) {
    const run = flat.runs.findLast((r) => r.at < at);
    if (run) {
      run.node.data = `${run.node.data.slice(0, at - run.at)}…`;
      removeFrom(root, after(run.node));
      return text.slice(0, at);
    }
  }
  if (tooManyLines) {
    const more = document.createElement('p');
    more.textContent = '…';
    root.append(more);
  }
  return text;
}

function anchor(link: TextLink, { labelHref }: CardLinks): HTMLAnchorElement {
  const a = document.createElement('a');
  if (link.kind === 'label') {
    a.setAttribute('href', labelHref(link.target));
    a.dataset.label = link.target;
  } else a.setAttribute('href', link.target);
  return a;
}

/** The link a card draws: live, and never what the card is dragged by. */
function dress(a: HTMLAnchorElement): void {
  a.classList.add('card-link');
  a.setAttribute('draggable', 'false');
  if (a.dataset.label !== undefined) return;
  a.setAttribute('target', '_blank');
  a.setAttribute('rel', 'noopener noreferrer nofollow');
}

/** Wraps the words that are links; the ones in code, or already linked, stay as they are. */
function linkify(flat: FlatText, text: string, links: CardLinks): void {
  const pointAt = (offset: number, last: boolean): Point | null => {
    const run = flat.runs.findLast((r) => (last ? r.at < offset : r.at <= offset));
    return run ? [run.node, offset - run.at] : null;
  };
  // From the last one back: wrapping a word splits its text node after it.
  for (const link of findLinks(text, links.labels).reverse()) {
    const start = pointAt(link.from, false);
    const end = pointAt(link.to, true);
    if (!start || !end) continue;
    if ([start, end].some(([node]) => node.parentElement?.closest('a, code, pre'))) continue;
    const range = document.createRange();
    range.setStart(...start);
    range.setEnd(...end);
    const a = anchor(link, links);
    a.append(range.extractContents());
    range.insertNode(a);
  }
}

/**
 * The html a card shows of a note's text, or of one of its items: cut where
 * Keep cuts it, with its addresses and labels as links. The input is the
 * server's allowlist html; what this adds is text, `<a>` and `<span>`.
 */
export function cardHtml(
  html: string,
  { limit, lines = BODY_LINES, links }: { limit: number; lines?: number; links: CardLinks },
): string {
  if (html === '') return '';
  const template = document.createElement('template');
  template.innerHTML = html;
  const root = template.content;
  const flat = flatten(root);
  linkify(flat, cut(root, flat, limit, lines), links);
  for (const a of root.querySelectorAll('a')) dress(a);
  return template.innerHTML;
}

/** The same for a title, which is cut by its own rule. */
export function cardTitleHtml(title: string, limit: number, links: CardLinks): string {
  const text = cutTitle(title, limit);
  return cardHtml(escapeHtml(text), { limit: Number.POSITIVE_INFINITY, links });
}

const NO_LABELS: CardLinks = { labels: [], labelHref: () => '' };

/** A text shown whole on a page of its own, with its addresses as links. */
export const wholeHtml = (html: string) =>
  cardHtml(html, {
    limit: Number.POSITIVE_INFINITY,
    lines: Number.POSITIVE_INFINITY,
    links: NO_LABELS,
  });

/** The links of a card that cannot be followed yet, as `.note-link` spans. */
export function inertLinks(html: string): string {
  if (!/<a[\s>]/i.test(html)) return html;
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const link of template.content.querySelectorAll('a')) {
    const span = document.createElement('span');
    span.className = 'note-link';
    span.append(...link.childNodes);
    link.replaceWith(span);
  }
  return template.innerHTML;
}
