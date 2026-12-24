import type { FullNote } from '@openkeep/shared';
import { flattenLabelTree, LIMITS } from '@openkeep/shared';
import { type KeyboardEvent, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import checkedSvg from '../../assets/icons/check-box.svg?raw';
import searchSvg from '../../assets/icons/search-48.svg?raw';
import { useBoardActions } from '../../hooks/use-board-actions.js';
import { useExtras } from '../../hooks/use-extras.js';
import { useLabelMutations, useNoteLabels } from '../../hooks/use-label-mutations.js';
import { useOrderedLabels } from '../../hooks/use-ordered-labels.js';
import { focusOnOpen } from '../../lib/focus-on-open.js';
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

/** What Enter acts on besides a label's id: the first row there is, or the one that makes a label. */
const FIRST = 'first';
const CREATE = 'create';

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Keep's washes: 4% under the pointer or on the row Enter acts on, 12% with the focus, 16% with both. */
const rowWashClass =
  'data-spot:bg-(--k-text-button-hover) has-[:focus]:bg-(--k-text-button-focus) data-spot:has-[:focus]:bg-(--k-text-button-both) active:bg-(--k-text-button-both)';
const createWashClass =
  'data-spot:bg-(--k-text-button-hover) focus:bg-(--k-text-button-focus) data-spot:focus:bg-(--k-text-button-both) active:bg-(--k-text-button-both)';

/**
 * Keep's "Label note" panel: the title, a filter/create field with a small
 * magnifier, then 29px checkbox rows (Roboto 13). Rendered inside a popup
 * (`labelPickerPopupClass`) or a sheet. Controlled, so the composer can
 * collect labels before the note exists.
 *
 * Typing picks out the label of that name, else the first that matches, and
 * Enter puts it on or takes it off; only when none matches does Enter make a
 * new one. The arrows walk the rows, round and round. A label made here stays
 * on top while the panel is open (Keep's script, 2026-12-23; MATRIX LAB-06).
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
  const extras = useExtras();
  const [filter, setFilter] = useState('');
  const [spot, setSpot] = useState<string | null>(null);
  /** The names made while the panel is open, the newest first. */
  const [made, setMade] = useState<string[]>([]);
  const [scrolled, setScrolled] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  /**
   * What a typed name leaves: rows of the flattened tree, so a sub-label sits
   * under its parent and indents. The filter matches the whole path, which is
   * what makes typing "work" surface everything filed under Work.
   */
  const look = (typed: string) => {
    const name = typed.trim();
    const wanted = normalizeForSearch(name);
    const rows = flattenLabelTree(labels ?? []).filter((r) =>
      normalizeForSearch(r.path).includes(wanted),
    );
    const exact = rows.find((r) => sameName(r.label.name, name) || sameName(r.path, name));
    return { rows, exact, canMake: name !== '' && !exact };
  };
  const { rows: found, canMake } = look(filter);
  const attachField = useCallback((field: HTMLInputElement | null) => {
    fieldRef.current = field;
    focusOnOpen(field);
  }, []);
  const age = (name: string) => {
    const at = made.indexOf(name.toLowerCase());
    return at === -1 ? made.length : at;
  };
  // The tree of the extras keeps its order.
  const rows = extras ? found : [...found].sort((a, b) => age(a.label.name) - age(b.label.name));
  const active = spot === FIRST ? (rows[0]?.label.id ?? null) : spot;

  const full = (labels?.length ?? 0) >= LIMITS.labelsPerUserMax;
  const create = () => {
    if (full) return;
    const name = filter.trim();
    onCreate(filter);
    onAdded?.();
    say(t('labelCreated', { name }));
    setMade((names) => [name.toLowerCase(), ...names]);
    setFilter('');
    setSpot(FIRST);
    fieldRef.current?.focus();
  };

  const controlOf = (row: string) =>
    panelRef.current?.querySelector<HTMLElement>(`[data-row="${row}"]`);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    const focused = (e.target as HTMLElement).dataset.row;
    const from = focused ?? active;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (from === null) return;
      if (from === CREATE) {
        create();
        return;
      }
      controlOf(from)?.click();
      if (focused) return;
      // From the field nothing with the focus changes: say what did.
      const name = rows.find((r) => r.label.id === from)?.label.name;
      say(t(selectedIds.includes(from) ? 'labelTakenOff' : 'labelAdded', { name }));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const order = rows.map((r) => r.label.id);
      const last = order.length - 1;
      if (canMake) order.push(CREATE);
      const at = from === null ? -1 : order.indexOf(from);
      const back = at === 0 ? order.length - 1 : at > 0 ? at - 1 : last;
      const to = order[e.key === 'ArrowDown' ? (at + 1) % order.length : back];
      if (!to) return;
      setSpot(to);
      controlOf(to)?.focus({ preventScroll: true });
    }
  };

  // Only the list moves: `scrollIntoView` would take the page along.
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = active && list?.querySelector(`[data-row="${active}"]`)?.closest('label');
    if (!list || !row) return;
    const foot = row.offsetTop + row.offsetHeight;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else list.scrollTop = Math.max(list.scrollTop, foot - list.clientHeight);
  }, [active]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the field and the rows in it
    <div
      ref={panelRef}
      className="flex w-full flex-col pt-[11px] font-sans text-(--k-label-picker-text)"
      onKeyDown={onKeyDown}
    >
      <div className="px-3 text-sm leading-[normal]">{title ?? t('labelNote')}</div>
      <div
        className={`relative px-3 py-2 transition-shadow duration-[218ms] ${
          scrolled ? 'shadow-(--k-label-picker-lift)' : ''
        }`}
      >
        <input
          ref={attachField}
          type="text"
          value={filter}
          placeholder={t('enterLabelName')}
          aria-label={t('enterLabelName')}
          maxLength={LIMITS.labelNameTyped}
          // No rule, as on Keep: the caret says that the field has the focus.
          className="block h-5 w-full border-transparent border-b bg-transparent py-[2px] pr-[22px] pl-[2px] text-(--k-field-text) text-[13px] leading-[normal] outline-none placeholder:text-(--k-field-hint)"
          onChange={(e) => {
            const next = look(e.target.value);
            setFilter(e.target.value);
            setSpot(
              next.canMake && next.rows.length === 0 ? CREATE : (next.exact?.label.id ?? FIRST),
            );
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 right-[11px] flex h-[18px] w-[18px] items-center justify-center text-(--k-label-picker-icon)"
        >
          <Icon svg={searchSvg} size={14} />
        </span>
      </div>
      <div
        ref={listRef}
        className="relative max-h-[262px] overflow-y-auto py-1.5"
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
      >
        {rows.map(({ label, depth, path }) => {
          const checked = selectedIds.includes(label.id);
          const mixed = mixedIds.includes(label.id);
          return (
            <label
              key={label.id}
              title={path}
              data-spot={active === label.id || undefined}
              // Keep's 29px rows: the 18px box 10px in, the name 7px after it.
              className={`flex min-h-[29px] cursor-pointer items-start pt-[5px] pr-2.5 pb-[3px] text-[13px] leading-[normal] ${rowWashClass}`}
              style={{ paddingLeft: 10 + depth * 16 }}
              onPointerEnter={() => setSpot(label.id)}
              onPointerLeave={() => setSpot((s) => (s === label.id ? null : s))}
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
                  data-row={label.id}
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
      {canMake && (
        <button
          type="button"
          data-row={CREATE}
          data-spot={(active === CREATE && !full) || undefined}
          disabled={full}
          className={`flex min-h-[30px] items-start border-(--outline-variant) border-t px-2.5 pt-[5px] pb-[3px] text-left text-[13px] leading-[normal] outline-none ${full ? '' : createWashClass}`}
          onPointerEnter={() => setSpot(CREATE)}
          onPointerLeave={() => setSpot((s) => (s === CREATE ? null : s))}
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
