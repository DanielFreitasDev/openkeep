import type { NoteItem } from '@openkeep/shared';
import { LIMITS, retextItem } from '@openkeep/shared';
import type { noteItems } from '../../db/schema/notes.js';
import { errors } from '../../lib/errors.js';
import { sanitizeItemHtml } from '../../lib/sanitize.js';

type ItemRow = typeof noteItems.$inferSelect;

/** The one place an item row becomes its DTO. */
export function toItemDto(row: ItemRow): NoteItem {
  return {
    id: row.id,
    text: row.text,
    html: row.html,
    checked: row.checked,
    indent: (row.indent === 1 ? 1 : 0) as 0 | 1,
    position: row.position,
  };
}

/**
 * An item's stored text and html for a write (COMP-02, DECISIONS #71).
 *
 * - `html` sent: it wins. Sanitized, rebuilt canonically, and `text` derived
 *   from it, so the plain projection can never disagree with what shows.
 *   `''` is the plain form, whose content is `text`.
 * - only `text` sent (the MCP, an old client, a plain API caller): the text is
 *   written and the item keeps its block format; its inline marks go, because
 *   they were tied to offsets the new text no longer has. Re-sending the same
 *   text changes nothing.
 * - neither: the item's current content (undefined for a patch).
 */
export function itemContent(
  input: { text?: string | undefined; html?: string | undefined },
  current: { text: string; html: string } = { text: '', html: '' },
): { text: string; html: string } | undefined {
  // `''` is the plain form: the item is Normal text with no marks, and
  // `text` (or what it already says) is its content.
  if (input.html === '') return { text: input.text ?? current.text, html: '' };
  if (input.html !== undefined) {
    const derived = sanitizeItemHtml(input.html);
    if (derived.text.length > LIMITS.itemTextMax) {
      throw errors.badRequest(`An item cannot exceed ${LIMITS.itemTextMax} characters`);
    }
    if (derived.html.length > LIMITS.itemHtmlMax) {
      throw errors.badRequest('Item formatting is too large');
    }
    return derived;
  }
  if (input.text !== undefined) return retextItem(current, input.text);
  return undefined;
}
