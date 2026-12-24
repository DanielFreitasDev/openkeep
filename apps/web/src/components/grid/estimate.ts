import type { FullNote } from '@openkeep/shared';
import { isMixedNote } from '@openkeep/shared';
import {
  BODY_LINES,
  CARD_LIMITS,
  CARD_ROWS,
  type CardLayout,
  cutPoint,
  cutTitle,
} from '../../lib/card-html.js';
import { cardAspects, collageLayout } from '../../lib/collage.js';
import { isLinksOnly, isPictureOnly, selectImageStack } from '../../lib/note-selectors.js';
import { completedRows, displayGroups, rowsOfItems } from '../notes/checklist-logic.js';

/**
 * Predicted card height, used to place a card the grid has not rendered yet.
 *
 * The grid only mounts the cards near the viewport, so most rows are laid out
 * from this guess and corrected by the ResizeObserver once they scroll in. It
 * only has to be close — a good guess keeps the scrollbar honest and the
 * correction invisible; a flat constant would make the page grow under the
 * user as they scroll.
 *
 * Numbers mirror NoteCard's box model (see the class names quoted per line).
 */

/** `pt-4 text-[20px] leading-[25px]`. */
const TITLE_LINE = 25;
const TITLE_PAD = 16;
/** `text-[14.6667px] leading-6`; a line with nothing in it is `.blank-line`. */
const BODY_LINE = 24;
const BLANK_LINE = 18;
/** A checklist row: `min-h-[31px]`, its 1px borders over and under `leading-6`. */
const ITEM_ROW_MIN = 31;
const ITEM_BORDERS = 2;
/** The "…" under the last row, when there are more. */
const MORE_ROWS = 18;
/** The "N completed items" toggle under its hairline. */
const CHECKED_HEADER = 40;
/** The chip row (`ChipRow`): 5px above and below, and 36px per line of chips. */
const CHIP_ROW_PAD = 10;
const CHIP_LINE = 36;
/** A chip around its 11px words, its margin included, and the narrowest one. */
const CHIP_CHROME = 26;
const CHIP_CHAR_W = 6.4;
const CHIP_MIN_W = 57;
/** The reminder's is an icon and a date. */
const REMINDER_CHIP_W = 150;
const MORE_CHIP_W = 34;
const PERSON_W = 28;
/** 34px buttons with 4px over and under. */
const TOOLBAR = 42;
/** Link previews on a card (`CardLinkPreviews`): the row, the taller one, "+ N MORE". */
const PREVIEW_ROW = 57;
const PREVIEW_ROW_ALONE = 89;
const PREVIEWS_MORE = 32;
const PREVIEWS_SHOWN = 3;
/** `px-4 py-3` around the words. */
const CONTENT_PAD_Y = 24;
const CONTENT_PAD_X = 32;
/** `min-h-[60px]` around the words and the chips. */
const MIN_CONTENT = 60;
/** The 1px border top and bottom. */
const BORDER = 2;
/** Average glyph advance, roughly: a 20px title, a 14.67px body. */
const TITLE_CHAR_W = 9.9;
const BODY_CHAR_W = 7.4;
/** A checklist row's words start past the 22px box cell and an 8px gap; a sub-item's, 25px further. */
const ITEM_TEXT_INSET = 30;
const SUB_ITEM_INSET = 25;
/** Images fall back to Keep's 4:3 card thumb when the size is unknown. */
const DEFAULT_IMAGE_ASPECT = 4 / 3;
/** `min-h-[60px]` around the pictures on a card that is only pictures. */
const MIN_PICTURES = 60;

function lines(text: string, charWidth: number, availW: number): number {
  if (text === '') return 0;
  const perLine = Math.max(1, Math.floor(availW / charWidth));
  return Math.max(1, Math.ceil(text.length / perLine));
}

const BLOCK_END =
  /<br\s*\/?>|<hr\s*\/?>|(?:<\/(?:p|div|li|h[1-6]|blockquote|pre)\s*>(?:\s*<\/[uo]l\s*>)?)+/gi;
/** Stands in for a line break while tags are stripped; never in note text. */
const MARK = String.fromCharCode(0);

/** Every block ends a line, cut where the card cuts them (`cardHtml`). */
function bodyHeight(bodyHtml: string, availW: number, limit: number): number {
  if (bodyHtml === '') return 0;
  const blocks = bodyHtml
    .replace(BLOCK_END, MARK)
    .replace(/<[^>]+>/g, '')
    .split(MARK);
  // Text after the final block end is markup slack, not one more line.
  if (blocks.length > 1 && blocks.at(-1)?.trim() === '') blocks.pop();
  let left = limit;
  let h = 0;
  for (const block of blocks.slice(0, BODY_LINES)) {
    const text = block.trim();
    h += text === '' ? BLANK_LINE : lines(cutText(text, left), BODY_CHAR_W, availW) * BODY_LINE;
    left -= text.length + 1;
    if (left <= 0) return h;
  }
  return blocks.length > BODY_LINES ? h + BODY_LINE : h;
}

function cutText(text: string, limit: number): string {
  return text.slice(0, cutPoint(text, limit) ?? text.length);
}

function checklistHeight(note: FullNote, availW: number, limit: number): number {
  const rows = rowsOfItems(note.items);
  const { unchecked, checked } = displayGroups(rows, true);
  /** The rows there is room for, and the "…" when that leaves some out. */
  const rowsOf = (items: typeof rows, room: number) =>
    items.slice(0, room).reduce(
      (sum, i) =>
        sum +
        Math.max(
          ITEM_ROW_MIN,
          ITEM_BORDERS +
            Math.max(
              1,
              lines(
                cutText(i.text, limit),
                BODY_CHAR_W,
                availW - ITEM_TEXT_INSET - i.indent * SUB_ITEM_INSET,
              ),
            ) *
              // A heading item (COMP-02) draws taller lines.
              (i.html.startsWith('<h1>') ? 32 : BODY_LINE),
        ),
      items.length > room ? MORE_ROWS : 0,
    );

  const h = rowsOf(unchecked, CARD_ROWS);
  if (checked.length === 0) return h;
  const room = isMixedNote(note) ? 0 : CARD_ROWS - unchecked.length;
  const shown = room > 0 && !note.completedCollapsed;
  return (
    h +
    CHECKED_HEADER +
    (shown
      ? rowsOf(
          completedRows(rows).map((r) => r.row),
          room,
        )
      : 0)
  );
}

function imagesHeight(note: FullNote, cardW: number): number {
  const aspects = selectImageStack(note.attachments).map((att) =>
    att.width && att.height ? att.width / att.height : DEFAULT_IMAGE_ASPECT,
  );
  let h = collageLayout(cardAspects(aspects)).height * (cardW - BORDER);
  // One mark for all the recordings.
  if (note.attachments.some((a) => a.kind === 'audio')) h += 40;
  // A download chip (name + extension) for each file, plus its gap.
  return h + 38 * note.attachments.filter((a) => a.kind === 'file').length;
}

/** One row of chips that wraps: the reminder, the labels, the people. */
function chipsHeight(note: FullNote, cardW: number, labelNames: ReadonlyMap<string, string>) {
  // The same three-or-two-and-a-count the card shows of labels and people.
  const shown = <T>(all: T[]) => (all.length > 3 ? all.slice(0, 2) : all);
  const names = note.labelIds.map((id) => labelNames.get(id) ?? '').sort();
  const others = note.collaborators.slice(1);
  const widths = [
    ...(note.reminder ? [REMINDER_CHIP_W] : []),
    ...shown(names).map((name) => Math.max(CHIP_MIN_W, CHIP_CHROME + name.length * CHIP_CHAR_W)),
    ...(names.length > 3 ? [MORE_CHIP_W] : []),
    ...shown(others).map(() => PERSON_W),
    ...(others.length > 3 ? [PERSON_W] : []),
  ];
  if (widths.length === 0) return 0;
  const room = cardW - BORDER - 20;
  let rows = 1;
  let used = 0;
  for (const width of widths) {
    if (used > 0 && used + width > room) {
      rows += 1;
      used = 0;
    }
    used += width;
  }
  return CHIP_ROW_PAD + rows * CHIP_LINE;
}

function previewsHeight(count: number, row: number): number {
  return Math.min(count, PREVIEWS_SHOWN) * row + (count > PREVIEWS_SHOWN ? PREVIEWS_MORE : 0);
}

const NO_NAMES: ReadonlyMap<string, string> = new Map();

/**
 * Predicted rendered height of `note`'s card at `cardW` pixels wide.
 * `labelNames` (id → name) tells how wide its label chips are; `layout`, how
 * much of the note fits.
 */
export function estimateNoteHeight(
  note: FullNote,
  cardW: number,
  labelNames: ReadonlyMap<string, string> = NO_NAMES,
  layout: CardLayout = 'grid',
): number {
  if (isPictureOnly(note)) {
    return Math.round(Math.max(MIN_PICTURES, imagesHeight(note, cardW)) + BORDER);
  }
  const limits = CARD_LIMITS[layout];
  const bodyW = Math.max(80, cardW - CONTENT_PAD_X);
  // Only the previews that came with the note: the others are on their way.
  const previews = note.linkPreviews ?? [];
  const linksOnly = isLinksOnly(note, previews);

  let content = CONTENT_PAD_Y;
  if (note.title) {
    const title = cutTitle(note.title, limits.title);
    content += TITLE_PAD + lines(title, TITLE_CHAR_W, bodyW) * TITLE_LINE;
  }
  const chips = chipsHeight(note, cardW, labelNames);
  if (linksOnly) {
    // Its words give way to the previews, and its toolbar slides over them.
    return Math.round(
      content -
        CONTENT_PAD_Y +
        chips +
        previewsHeight(previews.length, PREVIEW_ROW_ALONE) -
        1 +
        BORDER,
    );
  }
  if (note.type === 'list') {
    // A mixed note's text sits above its checklist.
    if (isMixedNote(note)) content += bodyHeight(note.bodyHtml, bodyW, limits.body);
    content += checklistHeight(note, bodyW, limits.item);
  } else content += bodyHeight(note.bodyHtml, bodyW, limits.body);

  return Math.round(
    Math.max(MIN_CONTENT, imagesHeight(note, cardW) + content + chips) +
      TOOLBAR +
      previewsHeight(previews.length, PREVIEW_ROW) +
      BORDER,
  );
}
