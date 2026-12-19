import addSvg from '@material-symbols/svg-700/outlined/add.svg?raw';
import type { FullNote, Label } from '@openkeep/shared';
import { flattenLabelTree, labelPath, splitLabelPath } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import checkedSvg from '../../assets/icons/check-box.svg?raw';
import searchSvg from '../../assets/icons/search.svg?raw';
import { useLabelMutations } from '../../hooks/use-label-mutations.js';
import { labelsQuery } from '../../lib/labels-api.js';
import { normalizeForSearch, selectBulkLabels } from '../../lib/note-selectors.js';
import { Icon } from '../Icon.js';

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
  initialFilter = '',
  title,
}: {
  selectedIds: string[];
  /** Labels only some of the notes carry — rendered indeterminate (bulk). */
  mixedIds?: string[];
  onToggle: (labelId: string, on: boolean) => void;
  initialFilter?: string;
  title?: string;
}) {
  const { t } = useTranslation('labels');
  const { data: labels } = useQuery(labelsQuery);
  const m = useLabelMutations();
  const [filter, setFilter] = useState(initialFilter);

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

  /**
   * Typing a path creates the chain: "Work/Ideas" makes Ideas under Work,
   * creating Work first when it is missing. Anything else would leave the
   * separator meaning one thing in the URL and another in this box.
   */
  const createAndAssign = async () => {
    const segments = splitLabelPath(filter);
    if (segments.length === 0) return;
    let parentId: string | null = null;
    let created: Label | null = null;
    for (const segment of segments) {
      const existing = (labels ?? []).find(
        (l) => l.parentId === parentId && l.name.toLowerCase() === segment.toLowerCase(),
      );
      if (existing) {
        parentId = existing.id;
        created = existing;
        continue;
      }
      created = await m.create.mutateAsync({ name: segment, parentId }).catch(() => null);
      if (!created) return;
      parentId = created.id;
    }
    if (created) onToggle(created.id, true);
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
          maxLength={225}
          // biome-ignore lint/a11y/noAutofocus: Keep focuses the filter on open (incl. `#` quick-label)
          autoFocus
          // Keep's field has no rule; OpenKeep draws one while it has the
          // keyboard focus, which it always has here (WCAG 2.4.7).
          className="block h-5 w-full border-transparent border-b bg-transparent py-[2px] pr-[22px] pl-[2px] text-(--k-label-picker-input) text-[13px] leading-[normal] outline-none placeholder:text-(--k-label-picker-placeholder) focus-visible:border-(--primary)"
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filter.trim() && !exactExists) void createAndAssign();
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
              className="flex h-[29px] cursor-pointer items-start pt-[5px] pr-2.5 text-[13px] leading-[normal] hover:bg-(--k-menu-hover)"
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
                  onChange={(e) => onToggle(label.id, e.target.checked)}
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
              <span className="truncate pt-0.5 pl-[7px]">{label.name}</span>
            </label>
          );
        })}
      </div>
      {filter.trim() !== '' && !exactExists && (
        <button
          type="button"
          className="flex items-center gap-2 border-(--outline-variant) border-t px-2.5 py-2 text-[13px] hover:bg-(--k-menu-hover)"
          onClick={() => void createAndAssign()}
        >
          <Icon svg={addSvg} size={16} />
          <span className="truncate">{t('createNamed', { name: filter.trim() })}</span>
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
  const { checked, mixed } = selectBulkLabels(notes);
  return (
    <LabelPicker
      title={t('labelNotes')}
      selectedIds={checked}
      mixedIds={mixed}
      onToggle={(labelId, on) => {
        for (const note of notes) {
          if (note.labelIds.includes(labelId) !== on)
            m.setNoteLabel.mutate({ noteId: note.id, labelId, on });
        }
      }}
    />
  );
}

/** The picker wired to a persisted note's label assignments. */
export function NoteLabelPicker({
  note,
  initialFilter,
}: {
  note: FullNote;
  initialFilter?: string;
}) {
  const m = useLabelMutations();
  return (
    <LabelPicker
      selectedIds={note.labelIds}
      onToggle={(labelId, on) => m.setNoteLabel.mutate({ noteId: note.id, labelId, on })}
      initialFilter={initialFilter}
    />
  );
}
