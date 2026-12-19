import type { FullNote } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import checkedSvg from '../../assets/icons/check-box.svg?raw';
import uncheckedSvg from '../../assets/icons/check-box-blank.svg?raw';
import chevronSvg from '../../assets/icons/chevron-right-18.svg?raw';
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
  if (note.type === 'list') return <ChecklistPreview note={note} onToggleItem={onToggleItem} />;

  if (!note.bodyHtml) return null;
  return <HtmlPreview html={note.bodyHtml} />;
}

/**
 * On the search screen the matched words come back marked; everywhere else
 * `useHighlightedHtml` hands the html straight back. Either way it is still
 * the server's allowlist, `<mark>` included.
 */
function HtmlPreview({ html }: { html: string }) {
  const marked = useHighlightedHtml(html);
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
 * live — Keep lets you tick items without opening the note.
 */
function ChecklistPreview({ note, onToggleItem }: { note: FullNote; onToggleItem: ToggleItem }) {
  const { t } = useTranslation('editor');
  const { data: settings } = useQuery(settingsQuery);
  const readOnly = !canEditContent(note);

  const rows: ChecklistRow[] = note.items.map((i) => ({ ...i, key: i.id }));
  const groups = displayGroups(rows, settings?.moveCheckedToBottom ?? true);
  const shownUnchecked = groups.unchecked.slice(0, MAX_UNCHECKED);
  const shownChecked = groups.checked.slice(0, MAX_CHECKED);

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
            <div className="flex font-display text-(--k-nav-icon) text-[15px] leading-[18px]">
              <Icon
                svg={chevronSvg}
                size={18}
                className="mr-2.5 rotate-90 text-(--k-glyph) opacity-54"
              />
              {t('completedItems', { count: groups.checked.length })}
            </div>
          </div>
          <div className="opacity-71">
            {shownChecked.map((row) => (
              <PreviewRow key={row.key} row={row} readOnly={readOnly} onCheck={toggle} />
            ))}
          </div>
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

function PreviewRow({ row, readOnly, onCheck }: PreviewRowProps) {
  const svg = row.checked ? checkedSvg : uncheckedSvg;
  // The 18px box sits in a 22px cell; the text starts 30px in (Keep).
  const boxClass = 'flex h-[18px] w-[18px] flex-none text-(--k-glyph) opacity-71';

  return (
    <div
      className={`flex h-[31px] items-center border-transparent border-y ${row.indent === 1 ? 'pl-6' : ''}`}
    >
      <div className="flex w-[22px] flex-none">
        {readOnly ? (
          <span className={boxClass}>
            <Icon svg={svg} size={18} />
          </span>
        ) : (
          // The card is one button that opens the note, and a button's content
          // is presentational: a checkbox nested in it would announce nothing
          // and still be a tab stop inside a control (axe: nested-interactive).
          // So the box here is a pointer shortcut only, hidden from assistive
          // tech; the keyboard and screen readers tick items in the open note.
          <span
            aria-hidden="true"
            data-card-box={row.text}
            data-checked={row.checked || undefined}
            // The ::after grows the hit area to 24×24 (WCAG 2.5.8) without
            // touching the 18px box or the row height; it is out of flow.
            className={`${boxClass} relative after:absolute after:-inset-[3px] hover:opacity-100`}
            onClick={(e) => {
              // The whole card is a button; ticking a box must not open the note.
              e.stopPropagation();
              onCheck(row, !row.checked);
            }}
          >
            <Icon svg={svg} size={18} />
          </span>
        )}
      </div>
      <span className={`ml-2 min-w-0 break-words ${row.checked ? 'line-through' : ''}`}>
        <HighlightedText text={row.text} />
      </span>
    </div>
  );
}
