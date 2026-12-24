import { LIMITS } from '../constants/limits.js';
import {
  bodyHtmlToItems,
  type ConvertibleItem,
  isBlankBody,
  itemsToBodyHtml,
  itemsToBulletHtml,
} from './item-html.js';
import { htmlToPlainText } from './text.js';

/** Why a note cannot show, or hide, its checkboxes: nothing is cut to make it fit (Keep). */
export type ConvertRefusal =
  | 'convert_too_many_lines'
  | 'convert_line_too_long'
  | 'convert_list_too_long';

export type ConvertedItem = ConvertibleItem & { html: string };

type Converted<T> =
  | (T & { refused?: undefined })
  | ({ [K in keyof T]?: undefined } & { refused: ConvertRefusal });

/**
 * Keep's "Show checkboxes": every paragraph or heading becomes an item with its
 * formatting, all unchecked. A body that already holds a markdown list converts
 * marker for marker — bullets, nesting and `[x]` boxes — so ticking checkboxes
 * on a list written by hand keeps its structure.
 */
export function textToItems(bodyHtml: string): Converted<{ items: ConvertedItem[] }> {
  const items = bodyHtmlToItems(bodyHtml);
  if (items.length > LIMITS.itemsPerNoteMax) return { refused: 'convert_too_many_lines' };
  if (items.some((item) => item.text.length > LIMITS.itemTextMax)) {
    return { refused: 'convert_line_too_long' };
  }
  return { items };
}

/** A line a device made an item of, under the id it gave it. */
export interface NamedLine {
  id: string;
  text: string;
}

/**
 * Which of a device's ids belongs to each of these lines, which another device
 * may have changed meanwhile: the lines that are the same at both ends keep
 * theirs, and so do those in between, line by line when they are as many, or
 * else the ones that say the same. A line the device did not know has none.
 */
export function idsOfLines(
  lines: readonly string[],
  named: readonly NamedLine[],
): (string | undefined)[] {
  const least = Math.min(lines.length, named.length);
  let head = 0;
  while (head < least && lines[head] === named[head]?.text) head++;
  let tail = 0;
  while (tail < least - head && lines.at(-1 - tail) === named.at(-1 - tail)?.text) tail++;
  const middle = named.slice(head, named.length - tail);
  const asMany = named.length === lines.length;
  return lines.map((text, i) => {
    if (i < head || asMany) return named[i]?.id;
    if (i >= lines.length - tail) return named[named.length - lines.length + i]?.id;
    const at = middle.findIndex((line) => line.text === text);
    return at === -1 ? undefined : middle.splice(0, at + 1).at(-1)?.id;
  });
}

/**
 * Keep's "Hide checkboxes": one paragraph (or heading) per item, with its
 * formatting, in the order the list shows them: ticked items last when they sit
 * at the bottom. Ticks and indents drop. As an OpenKeep extra the items become
 * a bullet list instead, which keeps both and converts back.
 *
 * A mixed note's own text stays first; a blank leftover body (`<p></p>`) is not
 * text and would only open the note with a gap.
 */
export function itemsToText(
  note: { bodyHtml: string; items: readonly ConvertedItem[] },
  { bullets, checkedLast }: { bullets: boolean; checkedLast: boolean },
): Converted<{ bodyHtml: string }> {
  const { items } = note;
  const inOrder = checkedLast
    ? [...items.filter((i) => !i.checked), ...items.filter((i) => i.checked)]
    : items;
  const own = isBlankBody(note.bodyHtml) ? '' : note.bodyHtml;
  const bodyHtml = own + (bullets ? itemsToBulletHtml(items) : itemsToBodyHtml(inOrder));
  if (htmlToPlainText(bodyHtml).length > LIMITS.noteBodyTextMax) {
    return { refused: 'convert_list_too_long' };
  }
  return { bodyHtml };
}
