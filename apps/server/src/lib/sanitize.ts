import {
  itemFields,
  NOTE_HTML_TAGS,
  NOTE_LINK_SCHEMES,
  noteLinkHref,
  parseItemHtml,
  parseNoteLinkHref,
} from '@openkeep/shared';
import sanitizeHtml from 'sanitize-html';

// Pure text↔html conversions live in @openkeep/shared (the MCP package needs
// them too); re-exported here so server modules keep a single import site.
export { htmlToMarkdown, htmlToPlainText, plainTextToHtml, renderMarkdown } from '@openkeep/shared';

/**
 * The note body vocabulary, enforced. v1.0 mirrored Keep web's formatting
 * surface exactly; the markdown work widened it to what markdown expresses
 * (NOTE_HTML_TAGS, DECISIONS #26) — still with no styling attributes at all.
 *
 * The three attributes that survive are the ones that carry meaning rather
 * than presentation: a link's target, an ordered list's first number, and the
 * code language. Links are additionally scheme-limited (no `javascript:`,
 * no `data:`) and open in a new tab with the opener severed — except a link to
 * another note, which is this app's own deep link and stays in this tab.
 */
const SAFE_HREF_RE = new RegExp(`^(${NOTE_LINK_SCHEMES.join('|')}):`, 'i');

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [...NOTE_HTML_TAGS],
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    ol: ['start'],
    code: ['class'],
  },
  allowedClasses: { code: ['language-*'] },
  allowedSchemes: [...NOTE_LINK_SCHEMES],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  // <b>/<i> normalize to the semantic tags TipTap emits; <del>/<strike> to <s>.
  transformTags: {
    b: 'strong',
    i: 'em',
    del: 's',
    strike: 's',
    // A link whose href does not survive the scheme check stops being a link
    // at all: `span` is outside the allowlist, so the tag goes and the text
    // stays (an anchor with no href is inert, but also invisible to the user).
    a: (tagName, attribs): sanitizeHtml.Tag => {
      const href = attribs.href ?? '';
      // A link to another note stays in this tab: it is the app's own deep
      // link, and a new window for it would be a second copy of the app.
      const noteId = parseNoteLinkHref(href);
      if (noteId) return { tagName, attribs: { href: noteLinkHref(noteId) } };
      if (!SAFE_HREF_RE.test(href)) return { tagName: 'span', attribs: {} };
      return {
        tagName,
        attribs: { href, target: '_blank', rel: 'noopener noreferrer nofollow' },
      };
    },
  },
};

export function sanitizeNoteHtml(html: string): string {
  return sanitizeHtml(html, OPTIONS);
}

const URL_RE = /https?:\/\/[^\s<>"']+/i;

export function detectLinks(text: string): boolean {
  return URL_RE.test(text);
}

/**
 * A checklist item's rich form (COMP-02): one p/h1/h2 block with
 * bold/italic/underline, nothing else. The allowlist strips everything the
 * vocabulary does not have (scripts with their content, attributes, links);
 * the canonical rebuild then writes the item afresh from its text runs, so the
 * stored string is always one this app produced.
 */
const ITEM_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'strong', 'em', 'u', 'b', 'i'],
  allowedAttributes: {},
  disallowedTagsMode: 'discard',
};

export function sanitizeItemHtml(html: string): { text: string; html: string } {
  const rich = parseItemHtml(sanitizeHtml(html, ITEM_OPTIONS));
  return itemFields(rich);
}
