import type { FullNote } from '@openkeep/shared';
import { isMixedNote, richItemOf, runsToInlineHtml } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import checkedSvg from '../../assets/icons/check-box.svg?raw';
import uncheckedSvg from '../../assets/icons/check-box-blank.svg?raw';
import chevronSvg from '../../assets/icons/chevron-right-18.svg?raw';
import { inertLinks } from '../../lib/card-html.js';
import { canEditContent } from '../../lib/note-permissions.js';
import { settingsQuery } from '../../lib/queries.js';
import { Icon } from '../Icon.js';
import type { ChecklistRow } from './checklist-logic.js';
import { displayGroups } from './checklist-logic.js';
import { HighlightedText, useHighlightedHtml } from './SearchHighlight.js';

/** A long list is truncated on the card; the note itself shows the rest. */
const MAX_UNCHECKED = 8;
const MAX_CHECKED = 6;

/** Ticking a preview box; the card owns the mutation so lists don't spawn one each. */
type ToggleItem = (itemId: string, checked: boolean) => void;

/**
 * Card content preview. bodyHtml is server-sanitized (or locally constructed
 * from escaped text) — rendering it raw is safe by contract.
 */
export function NoteBody({ note, onToggleItem }: { note: FullNote; onToggleItem: ToggleItem }) {
  if (note.type === 'list') {
    // A mixed note (DECISIONS #72) shows its text, then its checklist —
    // whether or not the extras that create one are on.
    if (!isMixedNote(note)) return <ChecklistPreview note={note} onToggleItem={onToggleItem} />;
    return (
      <>
        <HtmlPreview html={note.bodyHtml} />
        <ChecklistPreview note={note} onToggleItem={onToggleItem} />
      </>
    );
  }

  if (!note.bodyHtml) return null;
  return <HtmlPreview html={note.bodyHtml} />;
}

/**
 * On the search screen the matched words come back marked; everywhere else
 * `useHighlightedHtml` hands the html straight back. Either way it is still
 * the server's allowlist, `<mark>` included.
 */
function HtmlPreview({ html }: { html: string }) {
  const highlighted = useHighlightedHtml(html);
  const marked = useMemo(() => inertLinks(highlighted), [highlighted]);
  return (
    <div
      className="note-body max-h-[420px] overflow-hidden break-words font-text text-[14.6667px] text-on-surface leading-6"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: server-sanitized allowlist html (see lib/sanitize on the server)
      dangerouslySetInnerHTML={{ __html: marked }}
    />
  );
}

/**
 * The closed-card checklist: same grouping the editor uses, and the boxes are
 * live — Keep lets you tick items without opening the note. The card's content
 * lets the pointer through to the open control under it, so every control here
 * takes it back with `pointer-events-auto` (and `relative`, to be painted over
 * that control).
 */
function ChecklistPreview({ note, onToggleItem }: { note: FullNote; onToggleItem: ToggleItem }) {
  const { t } = useTranslation('editor');
  const { data: settings } = useQuery(settingsQuery);
  const readOnly = !canEditContent(note);
  // Keep's card folds its completed group with the same toggle the editor has;
  // the fold is the card's own, as in Keep, and opening the note shows it whole.
  const [collapsed, setCollapsed] = useState(false);

  const rows: ChecklistRow[] = note.items.map((i) => ({ ...i, key: i.id }));
  const groups = displayGroups(rows, settings?.moveCheckedToBottom ?? true);
  const shownUnchecked = groups.unchecked.slice(0, MAX_UNCHECKED);
  const shownChecked = collapsed ? [] : groups.checked.slice(0, MAX_CHECKED);

  const toggle = (row: ChecklistRow, checked: boolean) => onToggleItem(row.key, checked);

  // Keep's card list: 31px rows, a hairline before the completed group, its
  // "N completed items" toggle (chevron turned down, 10px before the words),
  // and the ticked rows faded to 71%.
  return (
    <div className="flex flex-col font-text text-[14.6667px] text-on-surface leading-6">
      {shownUnchecked.map((row) => (
        <PreviewRow key={row.key} row={row} readOnly={readOnly} onCheck={toggle} />
      ))}
      {groups.unchecked.length > shownUnchecked.length && (
        <span className="pl-[30px] text-on-surface-variant">…</span>
      )}

      {groups.checked.length > 0 && (
        <>
          <div className="pb-0.5">
            <div className="mt-[5px] mb-[14px] border-(--k-divider) border-b" />
            <button
              type="button"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((c) => !c)}
              className="pointer-events-auto relative flex rounded-sm font-display text-(--k-nav-icon) text-[15px] leading-[18px] outline-none focus-visible:outline-2 focus-visible:outline-(--primary)"
            >
              <Icon
                svg={chevronSvg}
                size={18}
                className={`mr-2.5 text-(--k-glyph) opacity-54 ${collapsed ? '' : 'rotate-90'}`}
              />
              {t('completedItems', { count: groups.checked.length })}
            </button>
          </div>
          {shownChecked.map((row) => (
            <PreviewRow key={row.key} row={row} readOnly={readOnly} onCheck={toggle} />
          ))}
        </>
      )}
    </div>
  );
}

interface PreviewRowProps {
  row: ChecklistRow;
  readOnly: boolean;
  onCheck: (row: ChecklistRow, checked: boolean) => void;
}

/**
 * A formatted item on the card (COMP-02): its marks, and a heading item in
 * the heading's size (Keep's card draws H1 items larger). The html is the
 * server's canonical item form, rebuilt from escaped text runs.
 */
function RichItemText({ row }: { row: ChecklistRow }) {
  const rich = richItemOf(row);
  const html = useHighlightedHtml(runsToInlineHtml(rich.runs));
  return (
    <span
      data-block={rich.block}
      className={`list-item-text ml-2 min-w-0 break-words ${row.checked ? 'line-through opacity-(--note-fade)' : ''}`}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: the item's canonical html, built from escaped text by @openkeep/shared and sanitized again by the server
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function PreviewRow({ row, readOnly, onCheck }: PreviewRowProps) {
  const { t } = useTranslation('editor');
  const svg = row.checked ? checkedSvg : uncheckedSvg;
  // The 18px box sits in a 22px cell; the text starts 30px in (Keep). A ticked
  // row fades to 71% (Keep) — set on the box and the words, not on the row: a
  // translucent row would be a layer of its own over the open control.
  const boxClass = 'flex h-[18px] w-[18px] flex-none text-(--k-glyph)';
  // A ticked row fades to --note-fade (Keep's 71%, a little less on the colors
  // where 71% would fall under 4.5:1) and its box to 71% of that; hover firms
  // either up one step.
  const boxShade = row.checked
    ? 'opacity-[calc(var(--note-fade)*0.71)] hover:opacity-(--note-fade) focus-visible:opacity-100'
    : 'opacity-71 hover:opacity-100 focus-visible:opacity-100';

  return (
    <div
      className={`flex min-h-[31px] items-center border-transparent border-y ${row.indent === 1 ? 'pl-6' : ''}`}
    >
      <div className="flex w-[22px] flex-none">
        {readOnly ? (
          <span
            className={`${boxClass} ${row.checked ? 'opacity-[calc(var(--note-fade)*0.71)]' : 'opacity-71'}`}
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
            // A 24×24 target (WCAG 2.5.8): 3px of padding round the 18px box,
            // taken back by a -3px margin so the box, the cell and the row
            // height stay where Keep has them.
            className={`${boxShade} pointer-events-auto relative -m-[3px] flex h-6 w-6 flex-none rounded-xs p-[3px] text-(--k-glyph) outline-none focus-visible:outline-2 focus-visible:outline-(--primary)`}
            onClick={() => onCheck(row, !row.checked)}
          >
            <Icon svg={svg} size={18} />
          </button>
        )}
      </div>
      {row.html ? (
        <RichItemText row={row} />
      ) : (
        <span
          className={`ml-2 min-w-0 break-words ${row.checked ? 'line-through opacity-(--note-fade)' : ''}`}
        >
          <HighlightedText text={row.text} />
        </span>
      )}
    </div>
  );
}
