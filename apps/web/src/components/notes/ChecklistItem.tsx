import { useTranslation } from 'react-i18next';
import checkedSvg from '../../assets/icons/check-box.svg?raw';
import uncheckedSvg from '../../assets/icons/check-box-blank.svg?raw';
import closeSvg from '../../assets/icons/close.svg?raw';
import dragSvg from '../../assets/icons/drag-handle.svg?raw';
import type { useRowDrag } from '../../hooks/use-row-drag.js';
import { itemSelection, itemTextLength } from '../../lib/item-dom.js';
import { Icon } from '../Icon.js';
import { IconButton } from '../IconButton.js';
import type { ChecklistRow } from './checklist-logic.js';
import { type ItemFormat, itemFormatFromKey, RichItemField } from './RichItemField.js';

/**
 * Which rows the find bar hit, and which one is the current match. Item text
 * lives in a rich item field, so the row is highlighted as a whole — the words
 * themselves can only be marked up in the rich-text body.
 */
export interface ChecklistFind {
  hits: ReadonlySet<string>;
  current: string | null;
}

/** What a row asks of its list; `delta` is 1 for down or in, -1 for up or out. */
export interface ItemActions {
  onText: (key: string, text: string, html: string) => void;
  /** A formatting shortcut inside the item. */
  onFormat: (key: string, command: ItemFormat) => void;
  /** The caret or the selection is in this item now. */
  onActivate: (key: string) => void;
  onCheck: (key: string, checked: boolean) => void;
  onIndent: (key: string, delta: 1 | -1) => void;
  onRemove: (key: string) => void;
  /** Enter, or a paste of several lines, over [start, end): each new line is a row. */
  onBreak: (key: string, start: number, end: number, lines?: readonly string[]) => void;
  /** Backspace at the start: the row joins the one above. */
  onMergeUp: (key: string) => void;
  /** An arrow at either end of the text: on to the row above or below. */
  onLeave: (key: string, delta: 1 | -1) => void;
  /** Keep's Ctrl+O / Ctrl+P. */
  onFocusRelative: (key: string, delta: 1 | -1) => void;
  /** Keep's Ctrl+Shift+O / Ctrl+Shift+P. */
  onMove: (key: string, delta: 1 | -1) => void;
  onEdit: (key: string) => void;
  onDeselect: (key: string) => void;
}

/** Which way an arrow key takes the caret out of the item: up (-1), down (1) or not at all. */
function leaves(e: React.KeyboardEvent<HTMLElement>): 1 | -1 | null {
  if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || !e.key.startsWith('Arrow')) return null;
  const at = itemSelection(e.currentTarget);
  if (!at || at.start !== at.end) return null;
  const up = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
  if (up) return at.start === 0 ? -1 : null;
  return at.end === itemTextLength(e.currentTarget) ? 1 : null;
}

interface ChecklistItemProps {
  row: ChecklistRow;
  /** `row.indent`, except mid-drag, where it is the level the drop would give. */
  indent: 0 | 1;
  readOnly: boolean;
  /** Keep offline: read-only, with the boxes dimmed to 15% (MATRIX OFF-08). */
  offlineLocked: boolean;
  /** An open parent over its completed sub-item: a faded reminder of whose it is. */
  ghost?: boolean;
  /** The drag handle's; absent, the row stays where it is. */
  handleProps?: ReturnType<ReturnType<typeof useRowDrag>['handleProps']>;
  inputRefs: React.RefObject<Map<string, HTMLDivElement>>;
  rowRefs: React.RefObject<Map<string, HTMLDivElement>>;
  /** Holds the non-typing item focus (`n`/`p`), an OpenKeep extra. */
  selected: boolean;
  /** OpenKeep extras: Tab indents, and Escape steps out of the field onto the item. */
  extras: boolean;
  onSelect: (key: string) => void;
  find?: ChecklistFind;
  actions: ItemActions;
}

/** One row of the checklist, in the editor and in the composer. */
export function ChecklistItem({
  row,
  indent,
  readOnly,
  offlineLocked,
  ghost = false,
  handleProps,
  inputRefs,
  rowRefs,
  selected,
  extras,
  onSelect,
  find,
  actions,
}: ChecklistItemProps) {
  const { t } = useTranslation('editor');
  const { key } = row;
  const hit = !ghost && row.id !== null && find?.hits.has(row.id) === true;
  const currentHit = hit && find?.current === row.id;
  const checked = row.checked && !ghost;

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const ctrl = e.ctrlKey || e.metaKey;
    // Keep's list keys work while typing: Ctrl+O / Ctrl+P go to the next
    // or previous item, and with Shift move this one the same way — O
    // to the next position (down), P to the previous one, as Keep's help
    // reads ("next/previous") and as Keep does.
    const letter = e.key.toLowerCase();
    if (ctrl && !e.altKey && (letter === 'o' || letter === 'p')) {
      e.preventDefault();
      e.stopPropagation();
      const delta = letter === 'o' ? 1 : -1;
      if (!e.shiftKey) actions.onFocusRelative(key, delta);
      else if (!readOnly) actions.onMove(key, delta);
      return;
    }
    if (readOnly || e.nativeEvent.isComposing) return;
    const command = itemFormatFromKey(e);
    if (command) {
      // The item's own formatting, not the browser's nor the body's.
      e.preventDefault();
      e.stopPropagation();
      actions.onFormat(key, command);
      return;
    }
    const leaving = leaves(e);
    if (leaving) {
      e.preventDefault();
      actions.onLeave(key, leaving);
    } else if (e.key === 'Escape') {
      // Keep closes the note from an item like from anywhere else; the
      // non-typing item selection (n/p, Shift+N/P) is an OpenKeep extra.
      if (!extras) return;
      // Step out of the field onto the item — the note stays open, and
      // the next Escape (from the item) closes it as usual.
      e.preventDefault();
      e.stopPropagation();
      onSelect(key);
    } else if (e.key === 'Backspace') {
      const selection = itemSelection(e.currentTarget);
      if (selection?.start !== 0 || selection.end !== 0) return;
      e.preventDefault();
      actions.onMergeUp(key);
    } else if ((ctrl && (e.key === ']' || e.key === '[')) || (e.key === 'Tab' && extras)) {
      // Tab goes on to the next control, as in Keep, unless the extras are on.
      e.preventDefault();
      actions.onIndent(key, e.key === ']' || (e.key === 'Tab' && !e.shiftKey) ? 1 : -1);
    }
  };

  return (
    /* biome-ignore lint/a11y/noStaticElementInteractions: the row is where the n/p selection parks — a focus destination, not a control (its checkbox, text and delete button are the controls) */
    <div
      ref={(el) => {
        if (ghost) return;
        if (el) rowRefs.current.set(key, el);
        else rowRefs.current.delete(key);
      }}
      data-find-current={currentHit ? 'true' : undefined}
      data-indent={indent}
      data-ghost={ghost || undefined}
      data-selected={selected ? 'true' : undefined}
      // Reachable by script, never by Tab: Tab belongs to the fields inside.
      tabIndex={-1}
      onKeyDown={(e) => {
        // Only while the row itself holds the focus; once the text field has it,
        // every key is text again.
        if (e.target !== e.currentTarget) return;
        // Enter goes back into the field; Escape is left alone, so it reaches
        // the modal and closes the note — one step further out, as expected.
        if (e.key === 'Enter') {
          e.preventDefault();
          actions.onEdit(key);
        }
      }}
      onBlur={(e) => {
        if (e.target === e.currentTarget) actions.onDeselect(key);
      }}
      // The ring follows the selection, not the DOM focus — a row is only ever
      // focused because it was selected, and it must not look picked while the
      // caret is in the field inside it.
      // Keep's row: 36px between two 1px rules that show while the caret is
      // in it, across the note even when the row is indented; drag handle,
      // box, text and delete at fixed offsets.
      className={`group/row flex-none border-transparent border-y outline-offset-1 outline-(--primary) focus-within:border-(--k-list-row-focus) has-[[role=checkbox]:focus-visible]:border-(--k-focus-frame) ${
        selected ? 'outline-2' : ''
      } ${checked ? 'opacity-(--note-fade)' : ''} ${
        hit ? (currentHit ? 'find-field find-field-current' : 'find-field') : ''
      }`}
    >
      <div className={`relative flex min-h-9 items-start ${indent === 1 ? 'ml-[25px]' : ''}`}>
        {handleProps && (
          <button
            {...handleProps}
            type="button"
            aria-label={t('dragItem')}
            className="absolute top-[3px] left-0 flex h-6 w-6 cursor-move touch-none text-(--k-glyph) opacity-54"
            tabIndex={-1}
          >
            <Icon svg={dragSvg} size={24} />
          </button>
        )}
        {/* biome-ignore lint/a11y/useSemanticElements: a native checkbox cannot carry the Material box glyph */}
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          disabled={readOnly || ghost}
          aria-label={row.text || t('listItemPlaceholder')}
          onClick={() => actions.onCheck(key, !row.checked)}
          // A 24x24 target (WCAG 2.5.8) with Keep's 18px box drawn in its middle,
          // where it always sat: 7px down, 24px in. Keep's ring hugs the box.
          className={`-outline-offset-1 absolute top-[4px] left-[21px] flex h-6 w-6 rounded-[5px] p-[3px] text-(--k-glyph) outline-(--k-focus-frame) focus-visible:outline-2 ${
            offlineLocked || ghost
              ? 'cursor-not-allowed opacity-15'
              : 'opacity-54 hover:opacity-87 focus:opacity-87 disabled:cursor-default disabled:hover:opacity-54'
          }`}
        >
          <Icon svg={checked ? checkedSvg : uncheckedSvg} size={18} />
        </button>
        <RichItemField
          text={row.text}
          html={row.html}
          readOnly={readOnly}
          disabled={ghost}
          label={t(
            ghost
              ? indent === 1
                ? 'listItemNameDisabledIndented'
                : 'listItemNameDisabled'
              : indent === 1
                ? 'listItemNameIndented'
                : 'listItemName',
          )}
          fieldRef={(el) => {
            if (ghost) return;
            if (el) inputRefs.current.set(key, el);
            else inputRefs.current.delete(key);
          }}
          className={`mt-[5px] mr-[45px] mb-[5px] ml-[53px] block min-h-[26px] min-w-0 flex-1 bg-transparent pt-0 pb-[2px] font-text text-[14.6667px] text-on-surface leading-6 outline-none ${
            checked ? 'line-through' : ''
          } ${ghost ? 'opacity-15' : ''}`}
          onChange={(text, html) => actions.onText(key, text, html)}
          onBreak={(start, end, lines) => actions.onBreak(key, start, end, lines)}
          onSelect={() => actions.onActivate(key)}
          onFocus={() => actions.onActivate(key)}
          onKeyDown={onKeyDown}
        />
        {!readOnly && !ghost && (
          <IconButton
            svg={closeSvg}
            label={t('deleteItem')}
            size={26}
            iconSize={18}
            bare
            className="absolute top-1 right-3 inline-flex items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-0 outline-none hover:bg-(--k-hover-strong) focus-visible:border-(--k-focus-frame) group-focus-within/row:opacity-100 group-hover/row:opacity-100"
            onClick={() => actions.onRemove(key)}
          />
        )}
      </div>
    </div>
  );
}
