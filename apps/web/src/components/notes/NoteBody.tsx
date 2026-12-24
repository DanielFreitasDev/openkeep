import type { FullNote } from '@openkeep/shared';
import { isMixedNote, richItemOf, runsToInlineHtml } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import checkedSvg from '../../assets/icons/check-box.svg?raw';
import uncheckedSvg from '../../assets/icons/check-box-blank.svg?raw';
import chevronSvg from '../../assets/icons/chevron-right-18.svg?raw';
import {
  CARD_LIMITS,
  CARD_ROWS,
  type CardLayout,
  type CardLinks,
  cardHtml,
} from '../../lib/card-html.js';
import { canEditContent } from '../../lib/note-permissions.js';
import { settingsQuery } from '../../lib/queries.js';
import { Icon } from '../Icon.js';
import type { ChecklistRow, CompletedRow } from './checklist-logic.js';
import { completedRows, displayGroups, rowsOfItems } from './checklist-logic.js';
import { useHighlightedHtml } from './SearchHighlight.js';

/** What the card's list asks for; the card owns the mutations so lists don't spawn some each. */
interface ListActions {
  onToggleItem: (itemId: string, checked: boolean) => void;
  /** The completed items fold away, or come back. */
  onCollapse: (collapsed: boolean) => void;
}

/** How the card shows its words: how many fit, and what they link to. */
interface TextProps {
  layout: CardLayout;
  links: CardLinks;
}

/**
 * Card content preview. bodyHtml is server-sanitized (or locally constructed
 * from escaped text) — rendering it raw is safe by contract.
 */
export function NoteBody({
  note,
  onToggleItem,
  onCollapse,
  offlineLocked = false,
  ...text
}: TextProps &
  ListActions & {
    note: FullNote;
    /** Keep's offline card: the boxes stay where they are, dimmed and inert. */
    offlineLocked?: boolean;
  }) {
  if (note.type === 'list') {
    // A mixed note (DECISIONS #72) shows its text, then its checklist —
    // whether or not the extras that create one are on.
    return (
      <>
        {isMixedNote(note) && <HtmlPreview html={note.bodyHtml} {...text} />}
        <ChecklistPreview
          note={note}
          onToggleItem={onToggleItem}
          onCollapse={onCollapse}
          offlineLocked={offlineLocked}
          {...text}
        />
      </>
    );
  }

  if (!note.bodyHtml) return null;
  return <HtmlPreview html={note.bodyHtml} {...text} />;
}

/**
 * On the search screen the matched words come back marked; everywhere else
 * `useHighlightedHtml` hands the html straight back. Either way it is still
 * the server's allowlist, plus `<mark>` and what `cardHtml` adds.
 */
function HtmlPreview({ html, layout, links }: TextProps & { html: string }) {
  const shown = useMemo(
    () => cardHtml(html, { limit: CARD_LIMITS[layout].body, links }),
    [html, layout, links],
  );
  return (
    <div
      className="note-body break-words font-text text-[14.6667px] text-on-surface leading-6"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: server-sanitized allowlist html (see lib/sanitize on the server)
      dangerouslySetInnerHTML={{ __html: useHighlightedHtml(shown) }}
    />
  );
}

/** What stands for the rows a card leaves out. */
const moreRows = <span className="font-sans text-[15px] leading-[18px]">…</span>;

/**
 * The closed-card checklist: same grouping the editor uses, and the boxes are
 * live — Keep lets you tick items without opening the note. The card's content
 * lets the pointer through to the open control under it, so every control here
 * takes it back with `pointer-events-auto` (and `relative`, to be painted over
 * that control).
 */
function ChecklistPreview({
  note,
  onToggleItem,
  onCollapse,
  offlineLocked,
  ...text
}: TextProps & ListActions & { note: FullNote; offlineLocked: boolean }) {
  const { t } = useTranslation('editor');
  const { data: settings } = useQuery(settingsQuery);
  const readOnly = !canEditContent(note);
  // Keep's card folds its completed group with the open note's own toggle.
  const collapsed = note.completedCollapsed ?? false;

  const rows = rowsOfItems(note.items);
  const groups = displayGroups(rows, settings?.moveCheckedToBottom ?? true);
  const below = groups.checked.length > 0 ? completedRows(rows) : [];
  // Ten rows in all (Keep): the completed items get what the open ones leave,
  // and where that is nothing their count stands alone, as it does in a note
  // that also has text.
  const room = isMixedNote(note) ? 0 : Math.max(0, CARD_ROWS - groups.unchecked.length);
  const completed = t('completedItems', { count: groups.checked.length });
  const completedClass = 'font-display text-(--k-nav-icon) text-[15px] leading-[18px]';

  const rowsOf = (rows: CompletedRow[]) =>
    rows.map(({ row, ghost }) => (
      <PreviewRow
        key={ghost ? `over:${row.key}` : row.key}
        row={row}
        ghost={ghost}
        readOnly={readOnly}
        offlineLocked={offlineLocked}
        onCheck={(row, checked) => onToggleItem(row.key, checked)}
        {...text}
      />
    ));

  // Keep's card list: 31px rows, a hairline before the completed group, its
  // "N completed items" toggle (chevron turned down, 10px before the words),
  // and the ticked rows faded to 71%.
  return (
    <div className="flex flex-col font-text text-[14.6667px] text-on-surface leading-6">
      {rowsOf(groups.unchecked.slice(0, CARD_ROWS).map((row) => ({ row, ghost: false })))}
      {groups.unchecked.length > CARD_ROWS && moreRows}

      {groups.checked.length > 0 && (
        <>
          <div className="pb-0.5">
            <div className="mt-[5px] mb-[14px] border-(--k-divider) border-b" />
            {room > 0 ? (
              <button
                type="button"
                aria-expanded={!collapsed}
                onClick={() => onCollapse(!collapsed)}
                className={`pointer-events-auto relative flex ${completedClass}`}
              >
                <Icon
                  svg={chevronSvg}
                  size={18}
                  className={`mr-2.5 text-(--k-glyph) opacity-54 ${collapsed ? '-rotate-90' : 'rotate-90'}`}
                />
                {completed}
              </button>
            ) : (
              <div className={completedClass}>
                <span className="mr-[5px]">+</span>
                {completed}
              </div>
            )}
          </div>
          {!collapsed && rowsOf(below.slice(0, room))}
          {!collapsed && room > 0 && below.length > room && moreRows}
        </>
      )}
    </div>
  );
}

interface PreviewRowProps extends TextProps, CompletedRow {
  readOnly: boolean;
  offlineLocked: boolean;
  onCheck: (row: ChecklistRow, checked: boolean) => void;
}

/** An item's first lines on the card (Keep's three). */
const ITEM_LINES = 3;

/**
 * An item's words on the card; a formatted one (COMP-02) has its marks, and a
 * heading item the heading's size (Keep's card draws H1 items larger). The
 * html is rebuilt from the item's text runs, escaped.
 */
function ItemText({ row, ghost, layout, links }: TextProps & CompletedRow) {
  const { text, html, checked } = row;
  const shown = useMemo(() => {
    const { runs } = richItemOf({ text, html });
    const { item: limit } = CARD_LIMITS[layout];
    return cardHtml(runsToInlineHtml(runs), { limit, lines: ITEM_LINES, links });
  }, [text, html, layout, links]);
  return (
    <span
      data-block={html ? richItemOf(row).block : undefined}
      className={`ml-2 min-w-0 break-words ${html ? 'list-item-text' : ''} ${
        checked ? 'line-through opacity-(--note-fade)' : ''
      } ${ghost ? 'opacity-[calc(var(--note-fade)*0.35)]' : ''}`}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: built from escaped text by @openkeep/shared; the formatted form is sanitized again by the server
      dangerouslySetInnerHTML={{ __html: useHighlightedHtml(shown) }}
    />
  );
}

/** The height of an item's first line, by its format (`.list-item-text`). */
const FIRST_LINE = { p: 'h-6', h1: 'h-7', h2: 'h-[26px]' };

/** How far the box of a row stands out, and what a pointer or the focus makes of it. */
function boxShade({ row, ghost, readOnly, offlineLocked }: Omit<PreviewRowProps, keyof TextProps>) {
  // A row over its completed sub-item, and every box while Keep is offline
  // (MATRIX OFF-06), take no tick.
  if (ghost) return 'cursor-not-allowed opacity-[calc(var(--note-fade)*0.15)]';
  if (offlineLocked) return 'cursor-not-allowed opacity-15';
  // A ticked row fades to --note-fade (Keep's 71%, a little less on the colors
  // where 71% would fall under 4.5:1) and its box to 71% of that; the pointer
  // or the focus firms either box up to 87%.
  const [shade, firmer] = row.checked
    ? [
        'opacity-[calc(var(--note-fade)*0.71)]',
        'hover:opacity-[calc(var(--note-fade)*0.87)] focus:opacity-[calc(var(--note-fade)*0.87)]',
      ]
    : ['opacity-71', 'hover:opacity-87 focus:opacity-87'];
  return readOnly ? shade : `${shade} ${firmer}`;
}

function PreviewRow(props: PreviewRowProps) {
  const { row, ghost, readOnly, offlineLocked, onCheck, layout, links } = props;
  const { t } = useTranslation('editor');
  const svg = row.checked ? checkedSvg : uncheckedSvg;
  const locked = offlineLocked || ghost;
  // The 18px box sits in a 22px cell; the text starts 30px in (Keep). A ticked
  // row fades to 71% (Keep) — set on the box and the words, not on the row: a
  // translucent row would be a layer of its own over the open control.
  return (
    <div
      className={`flex min-h-[31px] items-center border-transparent border-y focus-within:border-(--k-list-row-focus) has-[[role=checkbox]:focus-visible]:border-(--k-focus-frame) ${row.indent === 1 ? 'pl-[25px]' : ''}`}
    >
      <div className="flex min-w-0">
        {/* The box keeps to the middle of the item's first line; a blank item's
          sits 3px under the middle of its row (Keep, 2026-12-22). */}
        <div
          className={`flex w-[22px] flex-none items-center ${row.text === '' ? 'relative top-[3px]' : FIRST_LINE[richItemOf(row).block]}`}
        >
          {readOnly ? (
            <span
              className={`flex h-[18px] w-[18px] flex-none text-(--k-glyph) ${boxShade(props)}`}
            >
              <Icon svg={svg} size={18} />
            </span>
          ) : (
            // A real checkbox, named by the item (Keep: role checkbox, a tab
            // stop of its own). The card's open control is a sibling, not an
            // ancestor, so this is no control nested in another.
            // biome-ignore lint/a11y/useSemanticElements: a native checkbox cannot carry the Material box glyph
            <button
              type="button"
              role="checkbox"
              aria-checked={row.checked}
              aria-label={row.text || t('listItemPlaceholder')}
              data-card-box={row.text}
              data-checked={row.checked || undefined}
              aria-disabled={locked || undefined}
              tabIndex={locked ? -1 : undefined}
              // A 24×24 target (WCAG 2.5.8): 3px of padding round the 18px box,
              // taken back by a -3px margin so the box, the cell and the row
              // height stay where Keep has them.
              className={`${boxShade(props)} pointer-events-auto -outline-offset-1 relative -m-[3px] flex h-6 w-6 flex-none rounded-[5px] p-[3px] text-(--k-glyph) outline-(--k-focus-frame) focus-visible:outline-2`}
              onClick={locked ? undefined : () => onCheck(row, !row.checked)}
            >
              <Icon svg={svg} size={18} />
            </button>
          )}
        </div>
        <ItemText row={row} ghost={ghost} layout={layout} links={links} />
      </div>
    </div>
  );
}
