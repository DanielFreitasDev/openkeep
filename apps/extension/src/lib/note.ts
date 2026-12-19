/**
 * Turns a captured page into the note the API accepts. Pure on purpose: the
 * shape of a clip is the product here, so it is the part with the most tests.
 *
 * Body layout (link first, like Keep's own clipper, so the card always shows
 * where the note came from):
 *
 *   <p><a href="URL">URL</a></p>
 *   <p>what the user typed</p>        (optional, one paragraph per blank line)
 *   <blockquote><p>selected text</p></blockquote>   (optional)
 *
 * An image clip whose bytes could not be saved carries one more line, right
 * after the page link: `<p><a href="IMAGE_URL">IMAGE_URL</a></p>`.
 */

/** Mirrors `LIMITS` in @openkeep/shared; a unit test keeps them in step. */
export const NOTE_TITLE_MAX = 999;
export const NOTE_BODY_TEXT_MAX = 19_999;
export const NOTE_BODY_HTML_MAX = 100_000;

export interface ClipInput {
  /** The page's title (may be empty). */
  title: string;
  /** The page's address. */
  url: string;
  /** Text selected on the page; empty when nothing is. */
  selection?: string;
  /** Extra text typed by the user. */
  comment?: string;
  /**
   * The address of an image whose bytes could not be saved: it becomes a
   * second link so the note still says which image was meant. Only web
   * addresses of a sane length are kept (a `data:` URL is the image itself).
   */
  imageUrl?: string;
}

export interface BuiltNote {
  title: string;
  bodyHtml: string;
  /** True when the selection or comment had to be cut to fit the limits. */
  truncated: boolean;
}

const ELLIPSIS = '…';

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping them is the point
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clean(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, '');
}

/** Cuts to `max` UTF-16 units without splitting a surrogate pair. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 0) return '';
  let end = max - 1;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return `${text.slice(0, end).trimEnd()}${ELLIPSIS}`;
}

/** Only web addresses become links; the server's sanitizer drops anything else. */
export function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** The title for a note: the page's own, else its host, else the address. */
export function noteTitle(title: string, url: string): string {
  const fromPage = clean(title).replace(/\s+/g, ' ').trim();
  if (fromPage !== '') return clip(fromPage, NOTE_TITLE_MAX);
  try {
    const host = new URL(url).hostname;
    if (host !== '') return clip(host, NOTE_TITLE_MAX);
  } catch {
    // fall through
  }
  return clip(url.trim(), NOTE_TITLE_MAX);
}

/** Blank-line separated blocks become paragraphs; single newlines become `<br />`. */
function paragraphs(text: string): string[] {
  return clean(text)
    .split(/\n[ \t]*\n+/)
    .map((block) => block.trim())
    .filter((block) => block !== '')
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br />')}</p>`);
}

function linkParagraph(url: string): string {
  const shown = escapeHtml(url);
  return isWebUrl(url) ? `<p><a href="${shown}">${shown}</a></p>` : `<p>${shown}</p>`;
}

/** The longest image address worth putting in a note. */
export const IMAGE_URL_MAX = 2_000;

function render(url: string, comment: string, selection: string, imageUrl: string): string {
  const parts = [linkParagraph(url)];
  if (imageUrl !== '') parts.push(linkParagraph(imageUrl));
  parts.push(...paragraphs(comment));
  const quote = paragraphs(selection);
  if (quote.length > 0) parts.push(`<blockquote>${quote.join('')}</blockquote>`);
  return parts.join('');
}

export function buildNote(input: ClipInput): BuiltNote {
  const url = clean(input.url).trim();
  let comment = clean(input.comment ?? '').trim();
  let selection = clean(input.selection ?? '').trim();
  const rawImage = clean(input.imageUrl ?? '').trim();
  const imageUrl = isWebUrl(rawImage) && rawImage.length <= IMAGE_URL_MAX ? rawImage : '';
  let truncated = false;

  // The plain-text budget (Keep's 19,999 characters) covers the link, the
  // comment and the quote together; the comment wins over the quote.
  const room = NOTE_BODY_TEXT_MAX - url.length - imageUrl.length - 8;
  if (comment.length > room) {
    comment = clip(comment, Math.max(room, 0));
    truncated = true;
  }
  const quoteRoom = room - comment.length;
  if (selection.length > quoteRoom) {
    selection = clip(selection, Math.max(quoteRoom, 0));
    truncated = true;
  }

  // Escaping can inflate the markup past the HTML ceiling (a page full of `&`);
  // shrink the quote, then the comment, until it fits.
  let bodyHtml = render(url, comment, selection, imageUrl);
  while (bodyHtml.length > NOTE_BODY_HTML_MAX && (selection !== '' || comment !== '')) {
    truncated = true;
    if (selection !== '') selection = clip(selection, Math.floor(selection.length * 0.8));
    else comment = clip(comment, Math.floor(comment.length * 0.8));
    bodyHtml = render(url, comment, selection, imageUrl);
  }

  return { title: noteTitle(input.title, input.url), bodyHtml, truncated };
}

/**
 * A note that is not tied to any page ("New blank note"): just what the person
 * typed. No link, no title taken from a tab.
 */
export function buildBlankNote(input: { title: string; text: string }): BuiltNote {
  let text = clean(input.text).trim();
  let truncated = false;
  if (text.length > NOTE_BODY_TEXT_MAX) {
    text = clip(text, NOTE_BODY_TEXT_MAX);
    truncated = true;
  }
  let bodyHtml = paragraphs(text).join('');
  while (bodyHtml.length > NOTE_BODY_HTML_MAX && text !== '') {
    truncated = true;
    text = clip(text, Math.floor(text.length * 0.8));
    bodyHtml = paragraphs(text).join('');
  }
  const title = clip(clean(input.title).replace(/\s+/g, ' ').trim(), NOTE_TITLE_MAX);
  return { title, bodyHtml, truncated };
}
