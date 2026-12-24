import { LIMITS } from '../constants/limits.js';

/**
 * Keep links the addresses in a note where it shows them: the stored text
 * stays what was typed, and nothing is marked up. The rule is the one of its
 * editor (its own script, checked on screen 2026-12-22):
 *
 * - `https://…`, `http://…`, `ftp://…` and `www.…`, up to the next space;
 * - a bare host that ends in one of the endings below, or in any two letters,
 *   with its port and path;
 * - an e-mail address, with or without `mailto:`.
 */
const ENDINGS =
  'com|org|net|edu|gov|aero|biz|cat|coop|info|int|jobs|mobi|museum|name|pro|travel|arpa|asia|xxx|army|mil|post|tel|xyz|[a-z]{2}';
/** An address stops before the punctuation of the sentence around it. */
const LAST = '[^\\s`!)\\[\\]{};:\'".,<>?«»“”‘’]';
const WORD_ENDS = '(?![\\p{L}\\p{N}_])';
// The lengths are DNS's and SMTP's own. They also keep one long run of dots
// and letters from being read again from each of its characters.
const HOST = `[a-z0-9][a-z0-9.-]{0,252}\\.(?:${ENDINGS})${WORD_ENDS}(?::\\d{1,5})?`;
const MAIL = '(?:mailto:)?([\\w.+-]{1,64}@(?:[a-z0-9-]{1,63}\\.)+[a-z]{2,63})';
/**
 * A run of dots and letters that no address begins at, passed over as one: read
 * again from each of its dots, `a.a.a…` takes hundreds of times as long.
 */
const NOTHING = '[a-z0-9](?:(?!(?:https?|ftp)://|www\\.|mailto:)[a-z0-9.-])*';

const ADDRESS = new RegExp(
  '(?<![\\p{L}\\p{N}_])(?:' +
    [
      MAIL,
      `(?:((?:https?|ftp)://)|www\\.)[^\\s<>]+${LAST}`,
      `${HOST}[/#?][^\\s<>]*${LAST}`,
      `${HOST}/?`,
      `(${NOTHING})`,
    ].join('|') +
    ')',
  'giu',
);

/**
 * The web addresses again, for the queries that ask PostgreSQL whether a row
 * holds one (`text ~* pattern`). `hasWebLink` is the exact answer.
 */
export const WEB_LINK_POSIX_PATTERN = `((https?|ftp)://|\\mwww\\.)[^[:space:]<>]|(?<![[:alnum:]_@.-])[a-z0-9][a-z0-9.-]{0,252}\\.(${ENDINGS})\\M`;

/** One of the note's labels, as it can be written after a `#`. */
export interface LinkLabel {
  id: string;
  name: string;
}

export interface TextLink {
  /** Where it sits in the text. */
  from: number;
  to: number;
  /** The address it opens; for a label, its id. */
  target: string;
  kind: 'web' | 'mail' | 'label';
}

/** The `(` in `url` that wait for a `)`: `…/wiki/Mercury_(planet` waits for one. */
function openParens(url: string): number {
  let open = 0;
  for (const char of url) {
    if (char === '(') open++;
    else if (char === ')') open--;
  }
  return Math.max(0, open);
}

function mailLink(from: number, text: string, address: string): TextLink | null {
  const local = address.slice(0, address.indexOf('@'));
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  return { from, to: from + text.length, target: `mailto:${address}`, kind: 'mail' };
}

function addressLinks(text: string): TextLink[] {
  const found: TextLink[] = [];
  for (const match of text.matchAll(ADDRESS)) {
    const from = match.index;
    const [whole, mail, scheme, nothing] = match;
    if (nothing !== undefined) continue;
    if (mail !== undefined) {
      const link = mailLink(from, whole, mail);
      if (link) found.push(link);
      continue;
    }
    let to = from + whole.replace(/\*+$/, '').length;
    if (to === from + whole.length) {
      for (let open = openParens(whole); open > 0 && text[to] === ')'; open--) to++;
    }
    const url = text.slice(from, to);
    found.push({ from, to, target: scheme ? url : `http://${url}`, kind: 'web' });
  }
  return found;
}

/** `#name` for the labels the note has; the longest name wins where two fit. */
function labelLinks(text: string, labels: readonly LinkLabel[]): TextLink[] {
  if (labels.length === 0 || !text.includes('#')) return [];
  const byName = new Map(labels.map((label) => [label.name.toLowerCase(), label.id]));
  const names = [...byName.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'));
  const found: TextLink[] = [];
  for (const match of text.matchAll(new RegExp(`#(${names.join('|')})${WORD_ENDS}`, 'giu'))) {
    const target = byName.get((match[1] ?? '').toLowerCase());
    if (target === undefined) continue;
    found.push({ from: match.index, to: match.index + match[0].length, target, kind: 'label' });
  }
  return found;
}

/**
 * What Keep turns into links in one line of a note: the addresses, and the
 * `#label` of each label the note has.
 */
export function findLinks(text: string, labels: readonly LinkLabel[] = []): TextLink[] {
  const addresses = addressLinks(text);
  const free = labelLinks(text, labels).filter(
    (label) => !addresses.some((a) => label.from < a.to && a.from < label.to),
  );
  return [...addresses, ...free].sort((a, b) => a.from - b.from);
}

/** Whether the text holds a web address (Keep's "URLs" search filter). */
export function hasWebLink(text: string): boolean {
  return addressLinks(text).some((link) => link.kind === 'web');
}

/** The http(s) addresses in a text, each once, in order (client + server share the rule). */
export function extractUrls(text: string): string[] {
  const found = addressLinks(text)
    .map((link) => link.target)
    .filter((target) => /^https?:/i.test(target));
  return [...new Set(found)];
}

/**
 * The addresses of a note that get a preview: the ones in its text and its
 * items, minus those whose preview somebody took off (Keep's "Remove", which
 * lasts even when the address is deleted and typed again).
 */
export function previewUrls(
  bodyText: string,
  items: readonly { text: string }[],
  hidden: readonly string[] = [],
): string[] {
  const off = new Set(hidden);
  return extractUrls([bodyText, ...items.map((i) => i.text)].join('\n'))
    .filter((url) => url.length <= LIMITS.linkUrlMax && !off.has(url))
    .slice(0, LIMITS.linkPreviewsPerNoteMax);
}

/** Whether a text says nothing but these addresses. */
export function isOnlyUrls(text: string, urls: readonly string[]): boolean {
  const known = new Set(urls);
  let at = 0;
  for (const link of addressLinks(text)) {
    if (!known.has(link.target) || text.slice(at, link.from).trim() !== '') return false;
    at = link.to;
  }
  return at > 0 && text.slice(at).trim() === '';
}
