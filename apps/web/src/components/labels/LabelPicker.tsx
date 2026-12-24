import type { FullNote } from '@openkeep/shared';
import { flattenLabelTree, LIMITS, labelPath } from '@openkeep/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import checkedSvg from '../../assets/icons/check-box.svg?raw';
import searchSvg from '../../assets/icons/search.svg?raw';
import { useBoardActions } from '../../hooks/use-board-actions.js';
import { useLabelMutations, useNoteLabels } from '../../hooks/use-label-mutations.js';
import { useOrderedLabels } from '../../hooks/use-ordered-labels.js';
import { normalizeForSearch, selectBulkLabels } from '../../lib/note-selectors.js';
import { announce } from '../../stores/announcer.js';
import { Icon } from '../Icon.js';
import { CreateLabelText } from './CreateLabelText.js';

/** Material's indeterminate box, for a label only some of the picked notes carry. */
const indeterminateSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2m-2 10H7v-2h10z"/></svg>';

/**
 * Keep's "Label note" panel surface: 225px, 2px corners, the menu shadow, its
 * own sheet colour (#fff; #2d2e30 in the dark theme).
 */
export const labelPickerPopupClass =
  'w-[225px] rounded-[2px] bg-(--k-label-picker-bg) shadow-(--k-menu-shadow) outline-none';

/**
 * Keep's "Label note" panel: the title, a filter/create field with a small
 * magnifier, then 29px checkbox rows (Roboto 13). Rendered inside a popup
 * (`labelPickerPopupClass`) or a sheet. Controlled, so the composer can
 * collect labels before the note exists.
 */
export function LabelPicker({
  selectedIds,
  mixedIds = [],
  onToggle,
  onCreate,
  onAdded,
  say = announce,
  title,
}: {
  selectedIds: string[];
  /** Labels only some of the notes carry — rendered indeterminate (bulk). */
  mixedIds?: string[];
  onToggle: (labelId: string, on: boolean) => void;
  /** Makes the label at a typed path, and puts it on the notes. */
  onCreate: (path: string) => void;
  /** A label was put on, whether it was there or has just been made. */
  onAdded?: () => void;
  /** Speaks from the dialog the panel is open in; the page's live region otherwise. */
  say?: (text: string) => void;
  title?: string;
}) {
  const { t } = useTranslation('labels');
  const labels = useOrderedLabels();
  const [filter, setFilter] = useState('');

  const nq = normalizeForSearch(filter.trim());
  /**
   * Rows are the flattened tree, so a sub-label sits under its parent and
   * indents. The filter matches the whole path, which is what makes typing
   * "work" surface everything filed under Work.
   */
  const rows = flattenLabelTree(labels ?? []).filter((r) =>
    normalizeForSearch(r.path).includes(nq),
  );
  const exactExists = (labels ?? []).some(
    (l) =>
      normalizeForSearch(l.name) === nq || normalizeForSearch(labelPath(labels ?? [], l.id)) === nq,
  );

  const full = (labels?.length ?? 0) >= LIMITS.labelsPerUserMax;
  const create = () => {
    if (full) return;
    onCreate(filter);
    onAdded?.();
    say(t('labelCreated', { name: filter.trim() }));
    setFilter('');
  };

  return (
    <div className="flex w-full flex-col pt-[11px] font-sans text-(--k-label-picker-text)">
      <div className="px-3 text-sm leading-[normal]">{title ?? t('labelNote')}</div>
      <div className="relative mx-3 mt-2">
        <input
          type="text"
          value={filter}
          placeholder={t('enterLabelName')}
          aria-label={t('enterLabelName')}
          maxLength={LIMITS.labelNameTyped}
          // biome-ignore lint/a11y/noAutofocus: Keep focuses the filter on open
          autoFocus
          // Keep's field has no rule; OpenKeep draws one while it has the
          // keyboard focus, which it always has here (WCAG 2.4.7).
          className="block h-5 w-full border-transparent border-b bg-transparent py-[2px] pr-[22px] pl-[2px] text-(--k-label-picker-input) text-[13px] leading-[normal] outline-none placeholder:text-(--k-label-picker-placeholder) focus-visible:border-(--primary)"
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filter.trim() && !exactExists) create();
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-0 flex h-[18px] w-[18px] items-center justify-center text-(--k-label-picker-icon)"
        >
          <Icon svg={searchSvg} size={15} />
        </span>
      </div>
      {/* 14px over the first label and 6px under the last, rows or not. */}
      <div className="max-h-64 overflow-y-auto pt-[14px] pb-[6px]">
        {rows.map(({ label, depth, path }) => {
          const checked = selectedIds.includes(label.id);
          const mixed = mixedIds.includes(label.id);
          return (
            <label
              key={label.id}
              title={path}
              // Keep's 29px rows: the 18px box 10px in, the name 7px after it.
              className="flex min-h-[29px] cursor-pointer items-start pt-[5px] pr-2.5 pb-[3px] text-[13px] leading-[normal] hover:bg-(--k-menu-hover)"
              style={{ paddingLeft: 10 + depth * 16 }}
            >
              <span className="relative flex h-[18px] w-[18px] flex-none rounded-[2px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-(--primary)">
                {/* Uncontrolled: must flip in the click's frame; cache sync follows.
                    `indeterminate` has no attribute — it is DOM-only, so the ref
                    (re-run on every render) is the only way to keep it in sync.
                    Clicking one lands on checked=true: mixed → applies to all.
                    The native box stays the control (invisible, over Keep's
                    drawn one), so keyboards and screen readers get a checkbox. */}
                <input
                  type="checkbox"
                  defaultChecked={checked}
                  ref={(el) => {
                    if (el) el.indeterminate = mixed;
                  }}
                  className="peer absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none opacity-0"
                  onChange={(e) => {
                    onToggle(label.id, e.target.checked);
                    if (e.target.checked) onAdded?.();
                  }}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-[2px] left-[2px] h-[14px] w-[14px] rounded-[2px] border-(--k-label-picker-box) border-2 peer-checked:hidden peer-indeterminate:hidden"
                />
                <span className="pointer-events-none absolute inset-0 hidden text-(--k-label-picker-box) peer-checked:flex peer-indeterminate:hidden">
                  <Icon svg={checkedSvg} size={18} />
                </span>
                <span className="pointer-events-none absolute inset-0 hidden text-(--k-label-picker-box) peer-indeterminate:flex">
                  <Icon svg={indeterminateSvg} size={18} />
                </span>
              </span>
              <span className="min-w-0 max-w-[167px] pt-0.5 pl-[7px] [overflow-wrap:break-word]">
                {label.name}
              </span>
            </label>
          );
        })}
      </div>
      {filter.trim() !== '' && !exactExists && (
        <button
          type="button"
          disabled={full}
          className="flex min-h-[30px] items-start border-(--outline-variant) border-t px-2.5 pt-[5px] pb-[3px] text-left text-[13px] leading-[normal] enabled:hover:bg-(--k-menu-hover)"
          onClick={create}
        >
          <CreateLabelText name={filter.trim()} full={full} />
        </button>
      )}
    </div>
  );
}

/**
 * The picker wired to a multi-selection: tri-state boxes, and a toggle fans out
 * to the notes it actually changes (a mixed label lands on "apply to all").
 */
export function BulkLabelPicker({ notes }: { notes: FullNote[] }) {
  const { t } = useTranslation('labels');
  const m = useLabelMutations();
  const board = useBoardActions();
  const { checked, mixed } = selectBulkLabels(notes);
  const toggle = (labelId: string, on: boolean) => {
    const changing = notes.filter((n) => n.labelIds.includes(labelId) !== on);
    board.label(
      changing.map((n) => n.id),
      labelId,
      on,
    );
  };
  return (
    <LabelPicker
      title={notes.length > 1 ? t('labelNotes') : undefined}
      selectedIds={checked}
      mixedIds={mixed}
      onToggle={toggle}
      onCreate={(path) => void m.createPath(path).then((label) => label && toggle(label.id, true))}
    />
  );
}

/** The picker wired to a persisted note's label assignments. */
export function NoteLabelPicker({
  note,
  onAdded,
  say,
}: {
  note: FullNote;
  onAdded?: () => void;
  say?: (text: string) => void;
}) {
  const { put, create } = useNoteLabels(note.id);
  return (
    <LabelPicker
      selectedIds={note.labelIds}
      onToggle={put}
      onCreate={create}
      onAdded={onAdded}
      say={say}
    />
  );
}
