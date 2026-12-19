import { LIMITS } from '@openkeep/shared';

/** Share of the body ceiling at which the counter switches to "used / max". */
export const NEAR_LIMIT_RATIO = 0.9;

/**
 * The text the editor's counter reads: a list note counts its items (one per
 * line), a text note the plain text the server derives from the body — the
 * same text the body limit is enforced against.
 */
export function countedText(
  isList: boolean,
  items: readonly { text: string }[],
  bodyText: string | null | undefined,
  /** A list may also show text above its items (an OpenKeep extra); a text note always does. */
  showBody: boolean = !isList,
): string {
  return [showBody ? (bodyText ?? '') : '', isList ? items.map((i) => i.text).join('\n') : '']
    .filter((part) => part !== '')
    .join('\n');
}

/** Words are runs of non-space characters; characters are the raw length. */
export function countBody(text: string): { words: number; chars: number } {
  const trimmed = text.trim();
  return { words: trimmed === '' ? 0 : trimmed.split(/\s+/).length, chars: text.length };
}

/** From 90% of the ceiling on, the character count shows "used / max" in red. */
export function isNearBodyLimit(chars: number): boolean {
  return chars >= LIMITS.noteBodyTextMax * NEAR_LIMIT_RATIO;
}
