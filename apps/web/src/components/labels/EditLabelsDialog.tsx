import {
  draggable,
  dropTargetForElements,
  monitorForElements,
} from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { Dialog } from '@base-ui/react/dialog';
import { Popover } from '@base-ui/react/popover';
import checkSvg from '@material-symbols/svg-700/outlined/check.svg?raw';
import deleteSvg from '@material-symbols/svg-700/outlined/delete.svg?raw';
import dragSvg from '@material-symbols/svg-700/outlined/drag_indicator.svg?raw';
import editSvg from '@material-symbols/svg-700/outlined/edit.svg?raw';
import subdirectorySvg from '@material-symbols/svg-700/outlined/subdirectory_arrow_right.svg?raw';
import type { FlatLabel, Label } from '@openkeep/shared';
import {
  flattenLabelTree,
  LABEL_PATH_SEPARATOR,
  LIMITS,
  labelPath,
  sortLabels,
  splitLabelPath,
} from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import {
  type FocusEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import addKeepSvg from '../../assets/icons/add.svg?raw';
import checkKeepSvg from '../../assets/icons/check-18.svg?raw';
import closeKeepSvg from '../../assets/icons/close-18.svg?raw';
import deleteKeepSvg from '../../assets/icons/delete-48.svg?raw';
import pencilSvg from '../../assets/icons/edit-pencil.svg?raw';
import labelSvg from '../../assets/icons/label-filled.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import { useKeyScope } from '../../hooks/use-key-scope.js';
import { useLabelMutations } from '../../hooks/use-label-mutations.js';
import { labelsQuery } from '../../lib/labels-api.js';
import { announce } from '../../stores/announcer.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';
import { IconButton } from '../IconButton.js';
import { LiveAnnouncer } from '../LiveAnnouncer.js';
import { ConfirmDialog } from '../notes/ConfirmDialog.js';
import { dialogButtonClass } from '../text-button.js';
import { LabelDot, LabelStyleMenu } from './LabelStyleMenu.js';

const EMPTY_DIALOG_BINDINGS: Record<string, (e: KeyboardEvent) => void> = {};

/** A field's text while it is typed, for a dialog that closes over it. */
interface NameDraft {
  label: Label;
  name: string;
}

interface RowProps {
  onDraft: (draft: NameDraft | null) => void;
  /** Gives a label its new name; false when it keeps the old one, for now or for good. */
  onRename: (label: Label, name: string) => boolean;
  onDeleted: (label: Label) => void;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Keep says it with every key from the fiftieth character on. */
const sayTooLong = (value: string, say: string) => {
  if (value.length >= LIMITS.labelNameTyped) announce(say);
};

/**
 * Keep's "Edit labels" dialog, measured on keep.google.com: 300px, square,
 * a Google Sans 16 title, then 26px rows on a 45px pitch (button, 188px
 * field, button) and "Done" over a rule. Keep lists labels alphabetically;
 * with OpenKeep extras on, the list becomes OpenKeep's tree, with colours,
 * emoji, nesting and a manual order. What it answers to a name that is taken,
 * too long or one too many is Keep's as well (its script, 2026-12-22; MATRIX
 * LAB-01, LAB-02).
 */
export function EditLabelsDialog() {
  const { t } = useTranslation('labels');
  const activeDialog = useUiStore((s) => s.activeDialog);
  const setActiveDialog = useUiStore((s) => s.setActiveDialog);
  const { data: labels } = useQuery(labelsQuery);
  const m = useLabelMutations();
  const extras = useExtras();
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(true);
  /** The name just asked for is taken. */
  const [exists, setExists] = useState(false);
  const [merging, setMerging] = useState<{ from: Label; into: Label } | null>(null);
  const createRef = useRef<HTMLInputElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<NameDraft | null>(null);

  const open = activeDialog === 'edit-labels';
  useKeyScope('dialog', EMPTY_DIALOG_BINDINGS, open);
  useEffect(() => {
    if (open) return;
    setNewName('');
    setCreating(true);
    setExists(false);
    setMerging(null);
  }, [open]);
  if (!open) return null;

  const all = labels ?? [];
  const full = all.length >= LIMITS.labelsPerUserMax;

  /** The row for a new label stays as it is while the focus goes on to its ✓. */
  const leaveCreate = (e: FocusEvent<HTMLElement>) => {
    const row = e.currentTarget.parentElement;
    if (newName.trim() === '' && !row?.contains(e.relatedTarget)) setCreating(false);
  };

  const createIfValid = () => {
    const name = newName.trim();
    if (name === '') return;
    const path = splitLabelPath(name).join(LABEL_PATH_SEPARATOR);
    // Keep's labels are one flat list; in the tree, only the whole path is taken.
    const taken = all.some((l) => sameName(extras ? labelPath(all, l.id) : l.name, path));
    setExists(taken);
    if (taken) {
      announce(t('labelExists'));
      createRef.current?.focus();
      return;
    }
    void m.createPath(name).then((label) => {
      if (!label) return;
      announce(t('labelMade', { name }));
      if (all.length + 1 >= LIMITS.labelsPerUserMax) announce(t('limitReached'));
    });
    setNewName('');
  };

  const rename = (label: Label, name: string): boolean => {
    const next = name.trim();
    if (next === '' || next === label.name) return true;
    if (next.includes(LABEL_PATH_SEPARATOR)) {
      useSnackbarStore.getState().show({ message: t('nameHasSlash') });
      announce(t('nameHasSlash'));
      return false;
    }
    const into = all.find(
      (l) => l.id !== label.id && l.parentId === label.parentId && sameName(l.name, next),
    );
    if (into) {
      setMerging({ from: label, into });
      return false;
    }
    m.rename.mutate({ id: label.id, name: next });
    announce(t('labelRenamed', { name: next }));
    return true;
  };

  /** Whatever is still typed in a field counts, unless it asks something first. */
  const close = () => {
    const draft = draftRef.current;
    draftRef.current = null;
    if (draft && !rename(draft.label, draft.name)) return;
    setActiveDialog(null);
  };

  const rows: RowProps = {
    onDraft: (draft) => {
      draftRef.current = draft;
    },
    onRename: rename,
    onDeleted: (label) => {
      if (draftRef.current?.label.id === label.id) draftRef.current = null;
      announce(t('labelDeleted', { name: label.name }));
      popupRef.current?.focus();
    },
  };

  return (
    <Dialog.Root open onOpenChange={(o) => !o && !merging && close()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--k-dialog-scrim)" />
        <Dialog.Popup
          ref={popupRef}
          initialFocus={full ? popupRef : createRef}
          className={`fixed inset-0 z-50 m-auto flex h-fit max-h-[75vh] flex-col rounded-[1px] bg-(--k-dialog-bg) shadow-(--k-dialog-shadow) outline-none ${
            extras ? 'w-[min(92vw,360px)]' : 'w-[min(92vw,300px)]'
          }`}
        >
          <div className="min-h-0 flex-1 overflow-y-auto px-[15px] pt-[15px] pb-[24.5px]">
            <Dialog.Title className="font-display font-medium text-[16px] text-on-surface leading-[24.5px] tracking-[0.1px]">
              {t('editLabelsTitle')}
            </Dialog.Title>

            <div className={full ? 'hidden' : labelRowClass} style={{ marginTop: 10 }}>
              <button
                type="button"
                aria-label={creating ? t('common:cancel') : t('createLabelAction')}
                data-tooltip={creating ? t('common:cancel') : t('createLabelAction')}
                className={labelIconButtonClass}
                onBlur={leaveCreate}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (creating) {
                    setNewName('');
                    setCreating(false);
                    setExists(false);
                    createRef.current?.blur();
                  } else {
                    createRef.current?.focus();
                  }
                }}
              >
                <Icon svg={creating ? closeKeepSvg : addKeepSvg} size={18} />
              </button>
              <input
                ref={createRef}
                type="text"
                value={newName}
                maxLength={LIMITS.labelNameTyped}
                placeholder={t('createLabel')}
                aria-label={t('createLabel')}
                className={`${labelInputClass} ${creating ? 'border-(--k-label-edit-rule)' : 'border-transparent'}`}
                onFocus={() => setCreating(true)}
                onBlur={leaveCreate}
                onChange={(e) => {
                  setNewName(e.target.value);
                  sayTooLong(e.target.value, t('nameTooLong'));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') createIfValid();
                  // The first Escape empties the field, the next one closes the dialog.
                  if (e.key === 'Escape' && newName !== '') {
                    e.stopPropagation();
                    setNewName('');
                    setExists(false);
                  }
                }}
              />
              {creating && (
                <button
                  type="button"
                  aria-label={t('createLabelAction')}
                  data-tooltip={t('createLabelAction')}
                  className={labelIconButtonClass}
                  onBlur={leaveCreate}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={createIfValid}
                >
                  <Icon svg={checkKeepSvg} size={18} />
                </button>
              )}
            </div>

            {full && <p className={labelProblemClass}>{t('limitReached')}</p>}
            {exists && !full && <p className={labelProblemClass}>{t('labelExists')}</p>}

            {extras ? (
              <LabelList labels={all} {...rows} />
            ) : (
              <KeepLabelList labels={all} {...rows} />
            )}
          </div>

          <div className="flex justify-end border-(--k-palette-divider) border-t px-[10px] pt-[15px] pb-[19px]">
            <button
              type="button"
              className={dialogButtonClass}
              onClick={() => {
                createIfValid();
                close();
              }}
            >
              {t('common:done')}
            </button>
          </div>
          <LiveAnnouncer inDialog />
          {merging && (
            <ConfirmDialog
              open
              onOpenChange={(o) => !o && setMerging(null)}
              text={t('mergeQuestion', { from: merging.from.name, into: merging.into.name })}
              confirmLabel={t('merge')}
              onConfirm={() => {
                m.merge.mutate({ from: merging.from.id, into: merging.into.id });
                announce(t('labelMerged', { from: merging.from.name, into: merging.into.name }));
              }}
            />
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A 26px row: button, 15px, a 188px field, 15px, button (Keep's widths). */
const labelRowClass = 'flex h-[26px] items-center gap-[15px]';
const labelIconButtonClass =
  'flex h-[26px] w-[26px] flex-none items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-54 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame-faint)';
const labelInputClass =
  'h-[26px] w-[188px] min-w-0 flex-1 border-b bg-transparent font-medium font-sans text-(--k-field-text) text-sm outline-none placeholder:text-(--k-field-hint)';

const labelProblemClass =
  'p-[10px] font-sans text-(--k-field-problem) text-[11px] italic leading-[normal]';

/**
 * The name of a label while it is typed: Enter, the ✓ and leaving the row give
 * it, Escape takes it back. As on Keep the ✓ still counts once Tab has gone on
 * to it, and the cursor stays in the field after Enter. `asking`: a question
 * about the label is up, and has the focus only for a moment.
 */
function useLabelName(
  label: Label,
  { onDraft, onRename }: Pick<RowProps, 'onDraft' | 'onRename'>,
  asking: boolean,
) {
  const { t } = useTranslation('labels');
  const [name, setName] = useState(label.name);
  const [editing, setEditing] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const follow = useEffectEvent((next: string) => {
    if (!editing) setName(next);
  });
  useEffect(() => follow(label.name), [label.name]);

  const commit = () => {
    setEditing(false);
    onDraft(null);
    if (!onRename(label, name) || name.trim() === '') setName(label.name);
  };

  return {
    editing,
    leave: (e: FocusEvent<HTMLElement>) => {
      if (editing && !asking && !e.currentTarget.contains(e.relatedTarget)) commit();
    },
    field: {
      ref: fieldRef,
      type: 'text',
      value: name,
      maxLength: LIMITS.labelNameTyped,
      'aria-label': t('enterLabelName'),
      onFocus: () => setEditing(true),
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        setEditing(true);
        setName(e.target.value);
        onDraft({ label, name: e.target.value });
        sayTooLong(e.target.value, t('nameTooLong'));
      },
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') {
          e.stopPropagation();
          setEditing(false);
          onDraft(null);
          setName(label.name);
          toggleRef.current?.focus();
        }
      },
    },
    toggle: {
      ref: toggleRef,
      // The field keeps the focus until the click: Safari gives it to nobody,
      // which would count as leaving the row.
      onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
      onClick: () => {
        if (editing) {
          toggleRef.current?.focus();
          commit();
        } else {
          setEditing(true);
          fieldRef.current?.focus();
          fieldRef.current?.select();
        }
      },
    },
  };
}

/** Keep's list: every label by name, A to Z, each a delete button, a field and a pencil. */
function KeepLabelList({ labels, ...rows }: { labels: Label[] } & RowProps) {
  const sorted = useMemo(
    () =>
      [...labels].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [labels],
  );
  return (
    <>
      {sorted.map((label) => (
        <KeepLabelRow key={label.id} label={label} {...rows} />
      ))}
    </>
  );
}

function KeepLabelRow({ label, onDeleted, ...rowProps }: { label: Label } & RowProps) {
  const { t } = useTranslation('labels');
  const m = useLabelMutations();
  const [confirming, setConfirming] = useState(false);
  const { editing, leave, field, toggle } = useLabelName(label, rowProps, confirming);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own box
    <div
      role="group"
      aria-label={label.name}
      className={`group/klabel ${labelRowClass}`}
      style={{ marginTop: 19 }}
      onBlur={leave}
    >
      <button
        type="button"
        aria-label={t('deleteLabel')}
        data-tooltip={t('deleteLabel')}
        className={labelIconButtonClass}
        onClick={() => setConfirming(true)}
      >
        {/* The tag turns into a bin under the pointer or keyboard focus, as in Keep. */}
        <span className="flex group-focus-within/klabel:hidden group-hover/klabel:hidden">
          <Icon svg={labelSvg} size={18} />
        </span>
        <span className="hidden group-focus-within/klabel:flex group-hover/klabel:flex">
          <Icon svg={deleteKeepSvg} size={18} />
        </span>
      </button>
      <input
        {...field}
        placeholder={t('enterLabelName')}
        className={`${labelInputClass} ${editing ? 'border-(--k-label-edit-rule)' : 'border-transparent'}`}
      />
      <button
        type="button"
        {...toggle}
        aria-label={t('renameLabel')}
        data-tooltip={t('renameLabel')}
        className={labelIconButtonClass}
      >
        <Icon svg={editing ? checkKeepSvg : pencilSvg} size={18} />
      </button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        text={t('deleteLabelConfirm')}
        confirmLabel={t('common:delete')}
        onConfirm={() => {
          m.remove.mutate(label.id);
          onDeleted(label);
        }}
      />
    </div>
  );
}

/** Where a drop would land relative to the row it is over. */
type DropZone = 'before' | 'after' | 'inside';

interface DropTarget {
  labelId: string;
  zone: DropZone;
}

/**
 * The reorderable tree. A row's height splits three ways: the top and bottom
 * quarters mean "between siblings here", and the middle half means "inside
 * this one" — one gesture that both reorders and nests, because in a tree
 * those are the same move.
 *
 * Only the dragged label is written (one PATCH carrying its parent and one
 * fractional position, DECISIONS #12).
 */
function LabelList({ labels, ...rowProps }: { labels: Label[] } & RowProps) {
  const m = useLabelMutations();
  const rows = useMemo(() => flattenLabelTree(labels), [labels]);
  const labelsRef = useRef(labels);
  labelsRef.current = labels;
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const moveRef = useRef(m.move);
  moveRef.current = m.move;

  useEffect(() => {
    const targetAt = (location: {
      current: {
        input: { clientY: number };
        dropTargets: { data: Record<string, unknown>; element: Element }[];
      };
    }): DropTarget | null => {
      // Innermost target first — rows are the only drop targets here anyway.
      const hit = location.current.dropTargets[0];
      const labelId = hit?.data.labelId;
      if (typeof labelId !== 'string' || !hit) return null;
      const rect = hit.element.getBoundingClientRect();
      const offset = (location.current.input.clientY - rect.top) / rect.height;
      if (offset < 0.25) return { labelId, zone: 'before' };
      if (offset > 0.75) return { labelId, zone: 'after' };
      return { labelId, zone: 'inside' };
    };

    return monitorForElements({
      canMonitor: ({ source }) => typeof source.data.labelId === 'string',
      onDragStart: ({ source }) => setDraggingId(source.data.labelId as string),
      onDrag: ({ location }) => setTarget(targetAt(location)),
      onDrop: ({ source, location }) => {
        const drop = targetAt(location);
        setDraggingId(null);
        setTarget(null);
        if (!drop) return;
        const id = source.data.labelId as string;
        const all = labelsRef.current;
        const onto = all.find((l) => l.id === drop.labelId);
        if (!onto || onto.id === id) return;

        if (drop.zone === 'inside') {
          moveRef.current(id, onto.id, Number.MAX_SAFE_INTEGER);
          return;
        }
        // `move` counts in the destination list WITHOUT the dragged row, so
        // the index is taken from the siblings minus it.
        const siblings = sortLabels(all.filter((l) => l.parentId === onto.parentId && l.id !== id));
        const at = siblings.findIndex((l) => l.id === onto.id);
        if (at === -1) return;
        moveRef.current(id, onto.parentId, drop.zone === 'before' ? at : at + 1);
      },
    });
  }, []);

  return (
    <div className="mt-1 flex-1 overflow-y-auto px-2 pb-2">
      {rows.map((row) => (
        <LabelRow
          key={row.label.id}
          row={row}
          rows={rows}
          dragging={draggingId === row.label.id}
          zone={target?.labelId === row.label.id ? target.zone : null}
          {...rowProps}
        />
      ))}
    </div>
  );
}

function LabelRow({
  row,
  rows,
  dragging,
  zone,
  onDeleted,
  ...rowProps
}: {
  row: FlatLabel<Label>;
  rows: FlatLabel<Label>[];
  dragging: boolean;
  zone: DropZone | null;
} & RowProps) {
  const { label, depth, path } = row;
  const { t } = useTranslation('labels');
  const m = useLabelMutations();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { editing, leave, field, toggle } = useLabelName(label, rowProps, confirmingDelete);

  const siblings = rows.filter((r) => r.label.parentId === label.parentId);
  const siblingAt = siblings.findIndex((r) => r.label.id === label.id);
  /** Only a row with a sibling above it has somewhere to be filed into. */
  const nestInto = siblingAt > 0 ? siblings[siblingAt - 1]!.label : null;

  const rowRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return undefined;
      const cleanups = [
        draggable({ element: el, getInitialData: () => ({ labelId: label.id }) }),
        dropTargetForElements({ element: el, getData: () => ({ labelId: label.id }) }),
      ];
      return () => {
        for (const c of cleanups) c();
      };
    },
    [label.id],
  );

  /**
   * Keyboard parity for the drag, and the only accessible path to nesting:
   * ↑/↓ move a row among its siblings, → files it under the sibling above it,
   * ← lifts it out to sit after its parent. Same idiom as indenting a list.
   */
  const onHandleKey = (e: React.KeyboardEvent) => {
    const at = siblingAt;
    if (e.key === 'ArrowUp' && at > 0) {
      e.preventDefault();
      m.reorder(label.id, at - 1);
    } else if (e.key === 'ArrowDown' && at < siblings.length - 1) {
      e.preventDefault();
      m.reorder(label.id, at + 1);
    } else if (e.key === 'ArrowRight' && nestInto) {
      e.preventDefault();
      m.setParent(label.id, nestInto.id);
    } else if (e.key === 'ArrowLeft' && label.parentId) {
      e.preventDefault();
      const parent = rows.find((r) => r.label.id === label.parentId);
      const grandparentId = parent?.label.parentId ?? null;
      const uncles = rows.filter((r) => r.label.parentId === grandparentId);
      const parentAt = uncles.findIndex((r) => r.label.id === label.parentId);
      m.move(label.id, grandparentId, parentAt + 1);
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own box
    <div
      ref={rowRef}
      role="group"
      aria-label={path}
      onBlur={leave}
      data-testid="label-row"
      data-label-path={path}
      data-depth={depth}
      className={`group/label flex items-center gap-1 rounded px-1 py-0.5 ${
        dragging ? 'opacity-40' : ''
      } ${zone === 'before' ? 'border-(--primary) border-t-2' : ''} ${
        zone === 'after' ? 'border-(--primary) border-b-2' : ''
      } ${zone === 'inside' ? 'bg-accent-container ring-1 ring-(--primary) ring-inset' : ''}`}
      // Nesting is spatial, so the row itself carries the indent. The 0.75rem
      // step is the drag handle's width — a child starts where its parent's
      // mark does.
      style={{ marginLeft: `${depth * 0.75}rem` }}
    >
      {/* Drag by the handle only: the row also holds a text field, and a
          native drag started from it would swallow the caret. */}
      <button
        type="button"
        aria-label={t('reorderLabel', { name: path })}
        className="flex h-9 w-5 flex-none cursor-grab items-center justify-center text-on-surface-variant opacity-0 focus-visible:opacity-100 group-hover/label:opacity-100"
        onKeyDown={onHandleKey}
      >
        <Icon svg={dragSvg} size={16} />
      </button>

      <LabelStyleMenu label={label}>
        <Popover.Trigger
          aria-label={t('labelStyle', { name: label.name })}
          data-tooltip={t('labelStyle', { name: label.name })}
          className="flex h-9 w-7 flex-none items-center justify-center rounded hover:bg-(--surface-hover)"
        >
          <LabelDot label={label} />
        </Popover.Trigger>
      </LabelStyleMenu>

      <input
        {...field}
        className={`w-full bg-transparent py-1.5 text-on-surface text-sm outline-none ${
          editing ? 'border-(--outline) border-b' : 'border-transparent border-b'
        }`}
      />
      {/* Nesting without a mouse and without arrow keys: file this label under
          the sibling above it. Absent when there is no sibling above. */}
      {nestInto && (
        <IconButton
          svg={subdirectorySvg}
          label={t('nestLabel', { name: label.name, parent: nestInto.name })}
          size={36}
          iconSize={16}
          className="opacity-0 focus-visible:opacity-100 group-hover/label:opacity-100"
          onClick={() => m.setParent(label.id, nestInto.id)}
        />
      )}
      <IconButton
        {...toggle}
        svg={editing ? checkSvg : editSvg}
        label={t('renameLabel')}
        size={36}
        iconSize={16}
        className={
          editing ? '' : 'opacity-0 focus-visible:opacity-100 group-hover/label:opacity-100'
        }
      />
      <IconButton
        svg={deleteSvg}
        label={t('deleteLabel')}
        size={36}
        iconSize={16}
        className="opacity-0 focus-visible:opacity-100 group-hover/label:opacity-100"
        // A leaf goes on the click, like it always did. A folder takes its
        // sub-labels with it (the server cascades), and that is not something
        // to discover after the fact.
        onClick={() => {
          if (row.hasChildren) return setConfirmingDelete(true);
          m.remove.mutate(label.id);
          onDeleted(label);
        }}
      />
      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        text={t('deleteLabelTreeConfirm', { name: label.name })}
        confirmLabel={t('common:delete')}
        onConfirm={() => {
          m.remove.mutate(label.id);
          onDeleted(label);
        }}
      />
    </div>
  );
}
