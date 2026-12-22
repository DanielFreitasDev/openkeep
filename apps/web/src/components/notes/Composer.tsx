import {
  draggable,
  dropTargetForElements,
  monitorForElements,
} from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import type { DragLocationHistory } from '@atlaskit/pragmatic-drag-and-drop/types';
import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import noteStackSvg from '@material-symbols/svg-700/outlined/note_stack.svg?raw';
import type {
  AiListResult,
  Collaborator,
  NoteBackground,
  NoteColor,
  SetReminder,
} from '@openkeep/shared';
import {
  bodyHtmlToItems,
  deleteItemRange,
  htmlToPlainText,
  itemFields,
  itemsToBodyHtml,
  joinItems,
  LIMITS,
  richItemOf,
  splitItem,
} from '@openkeep/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { EditorContent, useEditor } from '@tiptap/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import addSvg from '../../assets/icons/add.svg?raw';
import addAlertSvg from '../../assets/icons/add-alert.svg?raw';
import archiveSvg from '../../assets/icons/archive.svg?raw';
import autoAwesomeSvg from '../../assets/icons/auto-awesome.svg?raw';
import brushSvg from '../../assets/icons/brush.svg?raw';
import checkboxSvg from '../../assets/icons/check-box.svg?raw';
import uncheckedSvg from '../../assets/icons/check-box-blank.svg?raw';
import closeSvg from '../../assets/icons/close.svg?raw';
import deleteKeepSvg from '../../assets/icons/delete-48.svg?raw';
import dragSvg from '../../assets/icons/drag-handle.svg?raw';
import imageSvg from '../../assets/icons/image.svg?raw';
import moreSvg from '../../assets/icons/more-vert.svg?raw';
import personAddSvg from '../../assets/icons/person-add.svg?raw';
import pinSvg from '../../assets/icons/pin.svg?raw';
import pinFilledSvg from '../../assets/icons/pin-filled.svg?raw';
import redoSvg from '../../assets/icons/redo.svg?raw';
import formatSvg from '../../assets/icons/text-format.svg?raw';
import undoSvg from '../../assets/icons/undo.svg?raw';
import { useAi } from '../../hooks/use-ai.js';
import { useAttachmentMutations } from '../../hooks/use-attachment-mutations.js';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { useExtras } from '../../hooks/use-extras.js';
import { useKeyScope } from '../../hooks/use-key-scope.js';
import { useLabelMutations } from '../../hooks/use-label-mutations.js';
import { useKeepCompact } from '../../hooks/use-layout.js';
import { useNoteMutations } from '../../hooks/use-note-mutations.js';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { useReorderFlip } from '../../hooks/use-reorder-flip.js';
import { labelSuggestions } from '../../lib/ai-api.js';
import {
  type ComposerRow,
  type ComposerSnapshot,
  createComposerHistory,
  dropComposerFuture,
  EMPTY_COMPOSER,
  recordComposerStep,
  redoComposer,
  undoComposer,
} from '../../lib/composer-history.js';
import type { DraftInvite } from '../../lib/drafts.js';
import { clearComposerDraft, saveComposerDraft } from '../../lib/drafts.js';
import { liftedRowPreview } from '../../lib/drag-preview.js';
import { itemSelection, setItemSelection } from '../../lib/item-dom.js';
import { applyItemFormat, type ItemFormatState, itemFormatState } from '../../lib/item-format.js';
import { labelsQuery } from '../../lib/labels-api.js';
import { selectHasTemplates } from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { sessionQuery, settingsQuery } from '../../lib/queries.js';
import { dropSlot, moveToSlot } from '../../lib/reorder.js';
import {
  chainFromCaret,
  KEEP_INPUT_RULES,
  NOTE_INPUT_RULES,
  noteExtensions,
  returnCaretOnCancel,
} from '../../lib/tiptap.js';
import { announce } from '../../stores/announcer.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { Icon } from '../Icon.js';
import { cardButtonClass, headerButtonClass, IconButton } from '../IconButton.js';
import { LabelChips } from '../labels/LabelChips.js';
import { LabelPicker, labelPickerPopupClass } from '../labels/LabelPicker.js';
import { SUGGEST_MIN_CHARS } from '../labels/LabelSuggestions.js';
import { keepMenuDisabledClass, keepMenuItemClass, keepMenuPopupClass } from '../menu-styles.js';
import { AiListForm } from './AiListForm.js';
import { FormatBar, ItemFormatBar } from './FormatBar.js';
import { ListIndentTip } from './ListIndentTip.js';
import { PICTURE_ACTION } from './NoteImages.js';
import { NotePicker, pickNoteLink } from './NotePicker.js';
import { PalettePopover } from './PalettePopover.js';
import { ReminderChip } from './ReminderChip.js';
import { ReminderPicker } from './ReminderPicker.js';
import { type ItemFormat, itemFormatFromKey, RichItemField } from './RichItemField.js';
import { ShareDialog } from './ShareDialog.js';
import { TemplatePickerDialog } from './TemplatePickerDialog.js';

const EMPTY_BINDINGS: Record<string, (e: KeyboardEvent) => void> = {};
const EMPTY_ROW = { text: '', html: '' };

/** The draft's rows as the items a new note is created with (empty rows dropped). */
function draftItems(rows: readonly ComposerRow[]) {
  return rows
    .filter((r) => r.text.trim() !== '')
    .map((r) => ({ text: r.text, html: r.html, checked: false, indent: 0 as const }));
}

/** An image chosen before the note exists; uploaded once it does. */
interface PendingImage {
  key: string;
  file: File;
  url: string;
}

/**
 * The Keep composer: collapsed "Take a note…" row that expands in place;
 * click-away saves; an empty one closes without a trace. Expanded, it
 * carries the same toolbar as the editor — everything that needs a note id
 * (reminder, labels, images, collaborators) is held as a draft and applied
 * right after the note is created.
 */
/** Whether the composer has taken the focus once since the app loaded. */
let focusedOnLoad = false;

export function Composer({
  defaultReminder,
  defaultLabelIds,
}: {
  /** The Reminders page starts every note with a reminder (Keep). */
  defaultReminder?: () => Date;
  /** A label's page starts every note with that label (Keep). */
  defaultLabelIds?: string[];
} = {}) {
  const { t } = useTranslation('notes');
  const m = useNoteMutations();
  const reminderM = useReminderMutations();
  const labelM = useLabelMutations();
  const attachmentM = useAttachmentMutations();
  const collaboratorM = useCollaboratorMutations();
  const { data: session } = useQuery(sessionQuery);
  const { data: settings } = useQuery(settingsQuery);
  const navigate = useNavigate();

  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState<'text' | 'list'>('text');
  /**
   * A list draft that also has text above it (R13, an OpenKeep extra): saved
   * as a list note whose body is that text (DECISIONS #72).
   */
  const [mixed, setMixed] = useState(false);
  const showBody = mode === 'text' || mixed;
  const [title, setTitle] = useState('');
  const [listRows, setListRows] = useState<ComposerRow[]>([]);
  const [pinned, setPinned] = useState(false);
  const [color, setColor] = useState<NoteColor>('default');
  const [background, setBackground] = useState<NoteBackground>('none');
  const [reminder, setReminder] = useState<SetReminder | null>(null);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  // On the Reminders page every new note opens with Keep's default reminder,
  // and on a label's page with that label.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the opening sets it; the reminder may be changed or removed afterwards
  useEffect(() => {
    if (!expanded) return;
    if (defaultLabelIds && defaultLabelIds.length > 0) {
      setLabelIds((ids) => [...new Set([...ids, ...defaultLabelIds])]);
    }
    if (!defaultReminder) return;
    setReminder({
      remindAt: defaultReminder().toISOString(),
      rrule: null,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  }, [expanded]);
  const [images, setImages] = useState<PendingImage[]>([]);
  const [invites, setInvites] = useState<DraftInvite[]>([]);
  const [showFormatBar, setShowFormatBar] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [labelPicker, setLabelPicker] = useState<{ open: boolean; seed: string }>({
    open: false,
    seed: '',
  });
  const [notePicker, setNotePicker] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const extras = useExtras();
  const ai = useAi();
  const queryClient = useQueryClient();
  const showSnack = useSnackbarStore((s) => s.show);
  const compact = useKeepCompact();
  const { data: hasTemplates } = useQuery({ ...notesQuery, select: selectHasTemplates });

  /**
   * "Help me create a list" (an OpenKeep AI extra): `asking` while the request
   * box is up, `drafted` once the answer became an ordinary list draft — which
   * is then edited, kept by closing, or thrown away with "Discard".
   */
  const [aiList, setAiList] = useState<null | 'asking' | 'drafted'>(null);

  // While composing, block grid/base shortcuts entirely (same as the editor
  // modal) — an open composer is an editing surface, not the board.
  useKeyScope('editor', EMPTY_BINDINGS, expanded);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const collapsedRef = useRef<HTMLInputElement | null>(null);
  // Set when the keyboard closes the composer, so focus lands back on the
  // collapsed field instead of falling to <body>.
  const refocusCollapsedRef = useRef(false);
  const newNoteImageRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // ------------------------------------------------------------- list rows
  /** The row that should hold the caret after the next render, and where in it. */
  const focusRowRef = useRef<{ key: string; start: number; end: number } | null>(null);
  const listInputRefs = useRef(new Map<string, HTMLDivElement>());
  const listRowRefs = useRef(new Map<string, HTMLElement>());
  /** The row being dragged right now — it leaves a gap while it travels. */
  const [dragRowKey, setDragRowKey] = useState<string | null>(null);
  /** The slot that drag would land in: the list renders in that order live. */
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const dropIndexRef = useRef(dropIndex);
  dropIndexRef.current = dropIndex;
  const listRowsRef = useRef(listRows);
  listRowsRef.current = listRows;

  useLayoutEffect(() => {
    const req = focusRowRef.current;
    if (req === null) return;
    const el = listInputRefs.current.get(req.key);
    if (!el) return;
    focusRowRef.current = null;
    el.focus();
    setItemSelection(el, req.start, req.end);
  });

  // ------------------------------------------------------------- undo/redo
  /**
   * The composer's own history (COMP-03): the switch between a note and a
   * list, and the list's rows. TipTap keeps the body's typing; the buttons
   * and Ctrl+Z reach for whichever surface was edited last.
   */
  const historyRef = useRef(createComposerHistory());
  const [historyDepth, setHistoryDepth] = useState({ undo: 0, redo: 0 });
  const syncHistory = useCallback(() => {
    const { past, future } = historyRef.current;
    setHistoryDepth((prev) =>
      prev.undo === past.length && prev.redo === future.length
        ? prev
        : { undo: past.length, redo: future.length },
    );
  }, []);
  const lastSurfaceRef = useRef<'body' | 'fields'>('fields');

  /** Rows changed by the user: on screen, and one step of the history. */
  const commitRows = (next: ComposerRow[], groupKey: string | null) => {
    listRowsRef.current = next;
    setListRows(next);
    lastSurfaceRef.current = 'fields';
    historyRef.current = recordComposerStep(
      historyRef.current,
      { ...historyRef.current.present, mode, mixed, rows: next },
      groupKey,
      Date.now(),
    );
    syncHistory();
  };

  /** Insert an empty row after `afterKey` (null = at the top) and focus it. */
  const addListRow = (
    afterKey: string | null,
    seed: { text: string; html: string } = EMPTY_ROW,
  ) => {
    const key = crypto.randomUUID();
    focusRowRef.current = { key, start: 0, end: 0 };
    const rows = listRowsRef.current;
    const idx = afterKey === null ? -1 : rows.findIndex((r) => r.key === afterKey);
    const next = [...rows];
    next.splice(idx + 1, 0, { key, ...seed });
    return next;
  };

  const removeListRow = (key: string) => {
    commitRows(
      listRowsRef.current.filter((r) => r.key !== key),
      null,
    );
  };

  /** Enter: split at the caret, both halves keeping their marks (as in the editor). */
  const splitListRow = (key: string, caret: number, end = caret) => {
    const row = listRowsRef.current.find((r) => r.key === key);
    if (!row) return;
    const rich = deleteItemRange(richItemOf(row), caret, end);
    const [head, tail] = splitItem(rich, Math.min(caret, end)).map(itemFields) as [
      { text: string; html: string },
      { text: string; html: string },
    ];
    const withHead = listRowsRef.current.map((r) => (r.key === key ? { ...r, ...head } : r));
    listRowsRef.current = withHead;
    commitRows(addListRow(key, tail), null);
  };

  /** Backspace at the start of a row: it joins the row above. */
  const mergeListRow = (key: string) => {
    const rows = listRowsRef.current;
    const idx = rows.findIndex((r) => r.key === key);
    const prev = rows[idx - 1];
    const row = rows[idx];
    if (!prev || !row) return;
    const joined = itemFields(joinItems(richItemOf(prev), richItemOf(row)));
    focusRowRef.current = { key: prev.key, start: prev.text.length, end: prev.text.length };
    commitRows(
      rows.filter((r) => r.key !== key).map((r) => (r.key === prev.key ? { ...r, ...joined } : r)),
      null,
    );
  };

  // ------------------------------------------------------- item formatting
  /** The row the "A" bar formats, and its last selection (the bar takes focus). */
  const activeRowRef = useRef<{ key: string; start: number; end: number } | null>(null);
  const [itemFormat, setItemFormat] = useState<ItemFormatState | null>(null);
  /** In a mixed draft, the half that had the caret last is what the bar formats. */
  const [formatTarget, setFormatTarget] = useState<'body' | 'items'>('body');

  const trackRow = (key: string) => {
    const el = listInputRefs.current.get(key);
    const selection = el ? itemSelection(el) : null;
    if (selection) activeRowRef.current = { key, ...selection };
    else if (activeRowRef.current?.key !== key) activeRowRef.current = { key, start: 0, end: 0 };
    setFormatTarget('items');
    const active = activeRowRef.current;
    const row = active && listRowsRef.current.find((r) => r.key === active.key);
    setItemFormat(row && active ? itemFormatState(row, active.start, active.end, el) : null);
  };

  const formatRow = (command: ItemFormat) => {
    const active = activeRowRef.current;
    const row = active && listRowsRef.current.find((r) => r.key === active.key);
    if (!active || !row) return;
    const el = listInputRefs.current.get(row.key);
    const live = el && document.activeElement === el ? itemSelection(el) : null;
    const start = live?.start ?? active.start;
    const end = live?.end ?? active.end;
    activeRowRef.current = { key: row.key, start, end };
    const fields = applyItemFormat(row, command, start, end, el);
    if (fields !== null) {
      focusRowRef.current = { key: row.key, start, end };
      commitRows(
        listRowsRef.current.map((r) => (r.key === row.key ? { ...r, ...fields } : r)),
        null,
      );
    }
    const updated = { ...row, ...(fields ?? {}) };
    setItemFormat(itemFormatState(updated, start, end, el));
  };

  /** The slot the pointer is over, or null when it names no new one. */
  const slotUnderPointer = useCallback((key: string, location: DragLocationHistory) => {
    const target = location.current.dropTargets[0];
    const overKey = target?.data.rowKey;
    if (!target || typeof overKey !== 'string') return null;
    const rect = (target.element as HTMLElement).getBoundingClientRect();
    const before = location.current.input.clientY < rect.top + rect.height / 2;
    return dropSlot(listRowsRef.current, key, overKey, before);
  }, []);

  const commitRowsRef = useRef(commitRows);
  commitRowsRef.current = commitRows;

  // Reorder by dragging a row's handle. Rows here are plain array order (the
  // note does not exist yet, so there are no fractional positions to patch) —
  // the list re-flows live while the row travels, and the drop keeps the order
  // the preview was already showing.
  useEffect(() => {
    return monitorForElements({
      canMonitor: ({ source }) => source.data.composerRow === true,
      onDrag: ({ source, location }) => {
        const key = source.data.rowKey;
        if (typeof key !== 'string') return;
        const slot = slotUnderPointer(key, location);
        if (slot !== null) setDropIndex((prev) => (prev === slot ? prev : slot));
      },
      onDrop: ({ source, location }) => {
        const key = source.data.rowKey;
        setDragRowKey(null);
        setDropIndex(null);
        if (typeof key !== 'string') return;
        // Released over no row at all: the gap the preview holds open is the
        // answer.
        const slot = slotUnderPointer(key, location) ?? dropIndexRef.current;
        if (slot === null) return;
        commitRowsRef.current(moveToSlot(listRowsRef.current, key, slot), null);
      },
    });
  }, [slotUnderPointer]);

  // The order on screen: the committed one, except mid-drag, where the dragged
  // row already sits in the slot it is heading for.
  const displayedRows = useMemo(
    () =>
      dragRowKey !== null && dropIndex !== null
        ? moveToSlot(listRows, dragRowKey, dropIndex)
        : listRows,
    [listRows, dragRowKey, dropIndex],
  );
  useReorderFlip(listRowRefs, displayedRows, dragRowKey !== null);

  // Draft mirror: the note id is fixed on the first mirrored write so a
  // create that never lands can be replayed (or deduped via 409) at next boot.
  const draftIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const [draftTick, setDraftTick] = useState(0);

  const editor = useEditor(
    {
      // Keep's `#` quick-labeling lives in the shared extension, which also
      // knows when `#` is markdown heading syntax instead.
      // `[[` links out of a note that does not exist yet, which is fine: the
      // link points at its target, and nothing points back until this one lands.
      extensions: noteExtensions(
        t('takeANote'),
        (seed) => setLabelPicker({ open: true, seed }),
        () => setNotePicker(true),
        { markdownPaste: extras },
      ),
      // The markdown extension owns pasted plain text end to end; StarterKit's
      // own paste rules are looser (they italicize `2 * 3 * 4`) and would fire
      // on the text this one deliberately leaves alone.
      enableInputRules: extras ? NOTE_INPUT_RULES : KEEP_INPUT_RULES,
      enablePasteRules: false,
      editorProps: {
        // ProseMirror's contenteditable has no implicit role; name it so the
        // expanded body stays the same "Take a note…" control as the collapsed row.
        attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': t('takeANote') },
      },
      onUpdate: () => {
        setDraftTick((n) => n + 1);
        lastSurfaceRef.current = 'body';
        // Typing after an undo makes the undone step unreachable.
        historyRef.current = dropComposerFuture(historyRef.current);
        syncHistory();
      },
      onFocus: () => setFormatTarget('body'),
    },
    [extras],
  );

  // Mirror the in-progress draft (trailing 300 ms). Cleared on create ack,
  // explicit discard or empty-note discard — never by reset(), which runs
  // before the create resolves.
  // biome-ignore lint/correctness/useExhaustiveDependencies: draftTick re-arms the mirror when the TipTap body (non-React state) changes
  useEffect(() => {
    if (!expanded) return;
    const timer = setTimeout(() => {
      const bodyHtml = showBody && editor && !editor.isEmpty ? editor.getHTML() : '';
      const items = mode === 'list' ? draftItems(listRows) : [];
      const hasContent = title.trim() !== '' || bodyHtml !== '' || items.length > 0;
      if (!hasContent) {
        if (!savingRef.current) clearComposerDraft();
        return;
      }
      draftIdRef.current ??= m.newNoteId();
      saveComposerDraft({
        note: {
          id: draftIdRef.current,
          type: mode,
          title: title.trim(),
          bodyHtml,
          items,
          pinned,
          color,
          background,
        },
        labelIds,
        reminder,
        invites,
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [
    expanded,
    mode,
    showBody,
    title,
    listRows,
    pinned,
    color,
    background,
    reminder,
    labelIds,
    invites,
    draftTick,
    editor,
    m.newNoteId,
  ]);

  const reset = () => {
    setAiList(null);
    setExpanded(false);
    setMode('text');
    setMixed(false);
    setTitle('');
    editor?.commands.clearContent();
    setListRows([]);
    historyRef.current = createComposerHistory();
    syncHistory();
    activeRowRef.current = null;
    setItemFormat(null);
    setFormatTarget('body');
    setPinned(false);
    setColor('default');
    setBackground('none');
    setReminder(null);
    setLabelIds([]);
    setInvites([]);
    setImages((prev) => {
      for (const img of prev) URL.revokeObjectURL(img.url);
      return [];
    });
    setShowFormatBar(false);
    setShowShare(false);
    setLabelPicker({ open: false, seed: '' });
  };

  /**
   * Closes the composer, keeping the draft as a note when there is anything to
   * keep. `onKept` hears the new note's id (or `null` when nothing was kept) as
   * soon as the note is in the cache, before the server has answered.
   */
  const save = async ({
    archive = false,
    onKept,
  }: {
    archive?: boolean;
    onKept?: (id: string | null) => void;
  } = {}) => {
    const items = mode === 'list' ? draftItems(listRows) : [];
    const bodyHtml = showBody && editor && !editor.isEmpty ? editor.getHTML() : '';
    // Snapshot the draft: reset() runs before the create resolves.
    const draft = {
      type: mode,
      title: title.trim(),
      bodyHtml,
      items,
      pinned,
      color,
      background,
      reminder,
      labelIds,
      files: images.map((img) => img.file),
      invites,
    };
    // A reminder alone is content to Keep: the note is kept, empty but for it.
    const hasContent =
      draft.title !== '' ||
      bodyHtml !== '' ||
      items.length > 0 ||
      draft.files.length > 0 ||
      draft.reminder !== null;
    // Reuse the mirrored draft id so the queued create and the draft agree;
    // savingRef keeps the mirror-clear path quiet while reset() empties state.
    savingRef.current = true;
    const id = draftIdRef.current ?? m.newNoteId();
    draftIdRef.current = null;
    reset();

    // Keep closes an empty composer without a word: no note, no snackbar.
    if (!hasContent) {
      savingRef.current = false;
      clearComposerDraft();
      onKept?.(null);
      return;
    }

    const creating = m.create
      .mutateAsync({
        id,
        type: draft.type,
        title: draft.title,
        bodyHtml: draft.bodyHtml,
        items: draft.items,
        pinned: draft.pinned,
        color: draft.color,
        background: draft.background,
      })
      // Failure feedback (toast + retry) comes from the mutation's onError.
      .catch(() => null);
    // Pictures join the offline media queue right away (DECISIONS #63): it
    // keeps them across a reload or a closed browser and uploads each one
    // once the create has landed, so nothing here has to wait for it.
    for (const file of draft.files) attachmentM.upload.mutate({ noteId: id, file });
    onKept?.(id);
    const note = await creating;
    savingRef.current = false;
    if (!note) return;

    if (draft.reminder) reminderM.set.mutate({ noteId: id, body: draft.reminder });
    for (const labelId of draft.labelIds)
      labelM.setNoteLabel.mutate({ noteId: id, labelId, on: true });
    for (const inv of draft.invites)
      collaboratorM.invite.mutate({ noteId: id, email: inv.email, role: inv.role });
    if (archive) m.archiveWithUndo(note);
    else suggestLabel(id, draft);
  };

  /**
   * A new note closed without a label: offer the account's best-fitting label
   * as a snackbar ("Add label …?" / Add). The editor shows up to three as
   * chips; here the composer is already gone, so the one best guess is enough.
   */
  const suggestLabel = (
    id: string,
    draft: { title: string; bodyHtml: string; items: { text: string }[]; labelIds: string[] },
  ) => {
    const text = [draft.title, htmlToPlainText(draft.bodyHtml), ...draft.items.map((i) => i.text)]
      .join(' ')
      .trim();
    const labels = queryClient.getQueryData(labelsQuery.queryKey) ?? [];
    if (!ai.embeddings || draft.labelIds.length > 0 || labels.length === 0) return;
    if (text.length < SUGGEST_MIN_CHARS) return;
    labelSuggestions(id).then(
      ([best]) => {
        const label = best && labels.find((l) => l.id === best.labelId);
        if (!label) return;
        showSnack({
          message: t('ai:addLabelQuestion', { name: label.name }),
          actionLabel: t('ai:add'),
          onAction: () => labelM.setNoteLabel.mutate({ noteId: id, labelId: label.id, on: true }),
        });
      },
      () => undefined,
    );
  };

  const startAiList = () => {
    setAiList('asking');
    setExpanded(true);
  };

  /** The draft becomes an ordinary list in the composer, to edit, keep or discard. */
  const applyAiList = (result: AiListResult) => {
    setMode('list');
    setTitle(result.title);
    const rows = result.items.map((text) => ({ key: crypto.randomUUID(), text, html: '' }));
    setListRows(rows);
    historyRef.current = createComposerHistory({ ...EMPTY_COMPOSER, mode: 'list', rows });
    syncHistory();
    setAiList('drafted');
  };

  /** The draft as it reads right now, body included. */
  const liveSnapshot = (): ComposerSnapshot => ({
    mode,
    mixed,
    rows: listRowsRef.current,
    bodyHtml: editor && !editor.isEmpty ? editor.getHTML() : '',
  });

  /**
   * A switch between a note and a list is one step: the present is first
   * brought up to date (the body's typing is TipTap's and not recorded), so
   * undoing the switch gives back the draft exactly as it was.
   */
  const recordSwitch = (before: ComposerSnapshot, after: ComposerSnapshot) => {
    historyRef.current = recordComposerStep(
      { ...historyRef.current, present: before, group: null },
      after,
      null,
      Date.now(),
    );
    lastSurfaceRef.current = 'fields';
    syncHistory();
  };

  /** Put the draft back the way a step remembers it (undo/redo). */
  const applySnapshot = (snapshot: ComposerSnapshot, live: ComposerSnapshot) => {
    setMode(snapshot.mode);
    setMixed(snapshot.mixed);
    listRowsRef.current = [...snapshot.rows];
    setListRows([...snapshot.rows]);
    // The body only comes back with a switch: typing in it is TipTap's to undo.
    if (editor && (live.mode !== snapshot.mode || live.mixed !== snapshot.mixed)) {
      editor
        .chain()
        .setMeta('addToHistory', false)
        .setContent(snapshot.bodyHtml, { emitUpdate: false })
        .run();
    }
    if (snapshot.mode === 'list') {
      const last = snapshot.rows.at(-1);
      if (last)
        focusRowRef.current = { key: last.key, start: last.text.length, end: last.text.length };
    } else {
      requestAnimationFrame(() => editor?.commands.focus('end'));
    }
  };

  const runHistory = (dir: 'undo' | 'redo') => {
    const bodyCan = (d: 'undo' | 'redo') =>
      showBody && editor !== null && (d === 'undo' ? editor.can().undo() : editor.can().redo());
    const body = () => {
      if (!bodyCan(dir) || !editor) return false;
      const chain = chainFromCaret(editor);
      (dir === 'undo' ? chain.undo() : chain.redo()).run();
      return true;
    };
    const fields = () => {
      const live = liveSnapshot();
      const next =
        dir === 'undo'
          ? undoComposer(historyRef.current, live)
          : redoComposer(historyRef.current, live);
      if (!next) return false;
      historyRef.current = next;
      syncHistory();
      applySnapshot(next.present, live);
      return true;
    };
    for (const run of lastSurfaceRef.current === 'body' ? [body, fields] : [fields, body]) {
      if (run()) return;
    }
  };
  const canUndo = historyDepth.undo > 0 || (showBody && (editor?.can().undo() ?? false));
  const canRedo = historyDepth.redo > 0 || (showBody && (editor?.can().redo() ?? false));

  const startList = () => {
    const key = crypto.randomUUID();
    const before = expanded ? liveSnapshot() : EMPTY_COMPOSER;
    const rows = [{ key, text: '', html: '' }];
    setMode('list');
    setMixed(false);
    listRowsRef.current = rows;
    setListRows(rows);
    // Keep: Undo is live right after "New list", and takes the composer back
    // to "Take a note…".
    if (!expanded) historyRef.current = createComposerHistory();
    recordSwitch(before, { ...before, mode: 'list', mixed: false, rows });
    // Keep says so even for a fresh list: "Text note converted to list note".
    announce(t('editor:convertedToList'));
    // Keep opens a new list with the caret already in its first item.
    focusRowRef.current = { key, start: 0, end: 0 };
    setExpanded(true);
  };

  // Keep's "New note with drawing": straight to the drawing editor — the note
  // is only created when ink is actually saved.
  const startDrawing = () =>
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, drawing: 'new' }),
      resetScroll: false,
    });

  // Keep's "Add drawing" in the composer's menu: the draft becomes a note (if
  // there is anything to keep) and the drawing editor opens on it.
  const addDrawing = () =>
    void save({
      onKept: (id) =>
        void navigate({
          to: '.',
          search: (old: Record<string, unknown>) => ({
            ...old,
            ...(id ? { note: id } : {}),
            drawing: 'new',
          }),
          resetScroll: false,
        }),
    });

  // Keep's "Show checkboxes" turns the draft's lines into list items, and
  // "Hide checkboxes" turns the items back into lines.
  // Formatting crosses both ways (COMP-02): paragraphs and headings become
  // items with their marks, and back.
  const toggleCheckboxes = () => {
    const before = liveSnapshot();
    if (mode === 'text') {
      const items = bodyHtmlToItems(editor?.getHTML() ?? '', LIMITS.itemTextMax);
      const rows = (items.length > 0 ? items : [EMPTY_ROW]).map((item) => ({
        key: crypto.randomUUID(),
        text: item.text,
        html: item.html,
      }));
      editor?.chain().setMeta('addToHistory', false).clearContent().run();
      listRowsRef.current = rows;
      setListRows(rows);
      setMode('list');
      setMixed(false);
      recordSwitch(before, { mode: 'list', mixed: false, rows, bodyHtml: '' });
      const last = rows[rows.length - 1];
      if (last)
        focusRowRef.current = { key: last.key, start: last.text.length, end: last.text.length };
      announce(t('editor:convertedToList'));
    } else {
      // A mixed draft's own text stays first; its items follow it.
      const html = (mixed ? before.bodyHtml : '') + itemsToBodyHtml(listRowsRef.current);
      listRowsRef.current = [];
      setListRows([]);
      setMode('text');
      setMixed(false);
      editor?.chain().setMeta('addToHistory', false).setContent(html, { emitUpdate: false }).run();
      recordSwitch(before, { mode: 'text', mixed: false, rows: [], bodyHtml: html });
      announce(t('editor:checkboxesHidden'));
    }
  };

  /** "Add checkboxes" (R13 extra): a checklist under the draft's text. */
  const addChecklistToDraft = () => {
    const before = liveSnapshot();
    const key = crypto.randomUUID();
    const rows = [{ key, text: '', html: '' }];
    listRowsRef.current = rows;
    setListRows(rows);
    setMode('list');
    setMixed(true);
    recordSwitch(before, { ...before, mode: 'list', mixed: true, rows });
    focusRowRef.current = { key, start: 0, end: 0 };
  };

  /** "Add text" (R13 extra): a text field above the draft's checklist. */
  const addTextToDraft = () => {
    const before = liveSnapshot();
    setMixed(true);
    recordSwitch(before, { ...before, mixed: true });
    requestAnimationFrame(() => editor?.commands.focus('end'));
  };

  const addImages = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    // Read the FileList here, not inside the state updater: the caller resets
    // the input right after (`value = ''`), which empties the live FileList
    // before React would run a lazy updater — the picked files would vanish.
    const picked = Array.from(files).map((file) => ({
      key: crypto.randomUUID(),
      file,
      url: URL.createObjectURL(file),
    }));
    setImages((prev) => [...prev, ...picked]);
    setExpanded(true);
  };

  const removeImage = (key: string) =>
    setImages((prev) => {
      const hit = prev.find((i) => i.key === key);
      if (hit) URL.revokeObjectURL(hit.url);
      return prev.filter((i) => i.key !== key);
    });

  // Click-away saves (Keep behavior). Popover portals live outside the root,
  // so ignore clicks inside any [data-composer-popover]; modal dialogs cover
  // the page entirely, so the listener stands down while one is open.
  useEffect(() => {
    if (!expanded || showShare) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (rootRef.current?.contains(target)) return;
      if (target.closest('[data-composer-popover]')) return;
      void save();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  });

  // Keep focuses the composer when the app loads — once: moving to another
  // page from the drawer leaves the focus on the row that was clicked.
  useEffect(() => {
    if (focusedOnLoad) return;
    focusedOnLoad = true;
    collapsedRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (expanded || !refocusCollapsedRef.current) return;
    refocusCollapsedRef.current = false;
    collapsedRef.current?.focus({ preventScroll: true });
  }, [expanded]);

  // Keyboard shortcuts: c → compose note, l → compose list.
  useEffect(() => {
    const onCompose = (e: Event) => {
      const kind = (e as CustomEvent<string>).detail;
      if (kind === 'list') startList();
      else {
        setMode('text');
        setExpanded(true);
      }
      window.scrollTo({ top: 0 });
    };
    document.addEventListener('openkeep:compose', onCompose);
    return () => document.removeEventListener('openkeep:compose', onCompose);
  });

  useEffect(() => {
    if (expanded && mode === 'text') editor?.commands.focus('end');
  }, [expanded, mode, editor]);

  // Object URLs outlive React state, so revoke whatever is left on unmount.
  const imagesRef = useRef(images);
  imagesRef.current = images;
  useEffect(
    () => () => {
      for (const img of imagesRef.current) URL.revokeObjectURL(img.url);
    },
    [],
  );

  const isDefaultColor = color === 'default';

  // The draft's collaborator list: me as owner + the pending invitations.
  const draftCollaborators: Collaborator[] = [
    ...(session
      ? [
          {
            userId: session.user.id,
            email: session.user.email,
            name: session.user.name,
            role: 'owner' as const,
          },
        ]
      : []),
    ...invites.map((inv) => ({
      userId: `pending:${inv.email}`,
      email: inv.email,
      name: inv.email,
      role: inv.role,
    })),
  ];

  const addItemsToBottom = settings?.addItemsToBottom ?? true;
  const addListRowButton = (
    // Keep's "+ Item da lista" row, as in the editor.
    <button
      type="button"
      aria-label={t('editor:addListItem')}
      className="relative flex h-[38px] w-full flex-none items-start p-[5px] text-left text-on-surface opacity-(--note-fade)"
      onClick={() =>
        commitRows(addListRow(addItemsToBottom ? (listRows.at(-1)?.key ?? null) : null), null)
      }
    >
      <span className="absolute top-[10px] left-6 flex h-[18px] w-[18px] text-(--k-glyph)">
        <Icon svg={addSvg} size={18} />
      </span>
      <span className="pt-[5px] pl-[53px] font-display text-[15px] leading-[normal]">
        {t('editor:listItemPlaceholder')}
      </span>
    </button>
  );

  return (
    // Keep's composer keeps 16px off the page's edges until it reaches 600px,
    // and sits 32px under the header (16px, and edge to edge, below 600px).
    <div
      className={`mx-auto mb-4 max-w-[600px] ${compact ? 'mt-4 w-full' : 'mt-8 w-[calc(100%-32px)]'}`}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: shortcuts bubble up from the inner inputs */}
      <div
        ref={rootRef}
        data-no-marquee
        data-note-color={color}
        className={`rounded-lg border ${
          expanded ? 'shadow-(--k-composer-open-shadow)' : 'shadow-(--k-composer-shadow)'
        }`}
        style={{
          background: `var(--note-${color})`,
          borderColor: isDefaultColor ? 'var(--outline)' : 'transparent',
        }}
        onKeyDown={(e) => {
          if (expanded && (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey))) {
            e.preventDefault();
            refocusCollapsedRef.current = true;
            void save();
          } else if (expanded && (e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) {
            const dir = e.key.toLowerCase() === 'y' || e.shiftKey ? 'redo' : 'undo';
            const inBody = editor?.view.dom.contains(e.target as Node) === true;
            // Inside the body ProseMirror has the key while its history lasts;
            // the title keeps its own native undo.
            if (inBody && (dir === 'undo' ? editor?.can().undo() : editor?.can().redo())) return;
            if ((e.target as HTMLElement).tagName === 'INPUT') return;
            e.preventDefault();
            runHistory(dir);
          }
        }}
      >
        {!expanded ? (
          // Keep's collapsed bar: a 44px field whose hint sits 16px in and 12px
          // down, and three 48px actions hung from the top edge, 6px apart and
          // 12px off the right.
          <div className="group/hint relative h-[44px]">
            {/* The hint is a layer over the field, as in Keep. Keep draws it
                greyscale while the field has the focus and subpixel-
                antialiased otherwise (2026-12-19 audit: 0 colour-fringed pixels
                on the freshly loaded board, 546 once the focus is elsewhere).
                Chrome draws subpixel text under the bar's shadow only on an
                opaque background of its own, so the layer repeats the bar's
                background until the field is focused
                (docs/learning/gotcha-chrome-subpixel-text-layers.md). */}
            <div
              aria-hidden
              className="pointer-events-none absolute top-0 left-0 bg-(--hint-bg) px-4 pt-3 font-display text-(--k-composer-hint) text-base leading-[22.08px] group-focus-within/hint:bg-transparent"
              style={{ '--hint-bg': `var(--note-${color})` } as React.CSSProperties}
            >
              {t('takeANote')}
            </div>
            <input
              ref={collapsedRef}
              type="text"
              aria-label={t('takeANote')}
              className="h-[44px] w-full bg-transparent px-4 pt-3 pb-[10px] font-display text-base text-on-surface leading-[22px] outline-none"
              onClick={() => setExpanded(true)}
              onKeyDown={(e) => {
                // Focused on load (Keep) but expands only on click/typing.
                if (e.key.length === 1 || e.key === 'Enter') {
                  e.preventDefault();
                  if (e.key.length === 1) editor?.commands.insertContent(e.key);
                  setExpanded(true);
                }
              }}
              readOnly
            />
            <div className="absolute top-[-1px] right-[11px] flex gap-1.5">
              <IconButton
                svg={checkboxSvg}
                label={t('newList')}
                bare
                className={headerButtonClass}
                onClick={startList}
              />
              <IconButton
                svg={brushSvg}
                label={t('newNoteWithDrawing')}
                bare
                className={headerButtonClass}
                onClick={startDrawing}
              />
              <IconButton
                svg={imageSvg}
                label={t('newNoteWithImage')}
                bare
                className={headerButtonClass}
                onClick={() => newNoteImageRef.current?.click()}
              />
              {extras && hasTemplates && (
                <IconButton
                  svg={noteStackSvg}
                  label={t('newFromTemplate')}
                  bare
                  className={headerButtonClass}
                  onClick={() => setShowTemplates(true)}
                />
              )}
              {ai.chat && (
                <IconButton
                  svg={autoAwesomeSvg}
                  label={t('ai:helpMeCreateList')}
                  bare
                  className={headerButtonClass}
                  onClick={startAiList}
                />
              )}
            </div>
            <input
              ref={newNoteImageRef}
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              className="hidden"
              onChange={(e) => {
                addImages(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
        ) : aiList === 'asking' ? (
          <AiListForm onDrafted={applyAiList} onCancel={() => reset()} />
        ) : (
          <div className="flex flex-col">
            {aiList === 'drafted' && (
              <div className="flex items-center justify-between gap-2 border-(--outline-variant) border-b px-4 py-1.5 text-on-surface-variant text-xs">
                <span className="flex items-center gap-1.5">
                  <Icon svg={autoAwesomeSvg} size={14} />
                  {t('ai:draftedList')}
                </span>
                <button
                  type="button"
                  className="rounded px-2 py-1 font-medium text-primary text-sm outline-none hover:bg-(--surface-hover) focus-visible:bg-(--surface-hover)"
                  onClick={() => {
                    reset();
                    clearComposerDraft();
                  }}
                >
                  {t('ai:discard')}
                </button>
              </div>
            )}
            {images.length > 0 && (
              <div className="overflow-hidden rounded-t-lg">
                {images.map((img, i) => (
                  <div key={img.key} className="group/img relative">
                    <img
                      src={img.url}
                      alt={t('imageAlt', { count: images.length, index: i + 1 })}
                      className="block h-auto w-full"
                    />
                    {/* The open note's own control (MEDIA-07). */}
                    <div className="absolute right-[5px] bottom-[5px]">
                      <IconButton
                        svg={deleteKeepSvg}
                        label={t('removeImage')}
                        size={30}
                        iconSize={18}
                        bare
                        className={PICTURE_ACTION}
                        onClick={() => removeImage(img.key)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {/* Keep's expanded composer: a 41px Google Sans title with the pin
                hung 5px down and 12px in, over the full-width field. */}
            <div className="relative flex items-start">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('title')}
                aria-label={t('title')}
                maxLength={999}
                className="block h-[41px] w-full bg-transparent px-4 pt-[15px] pb-[2px] font-display text-[20px] text-on-surface leading-6 tracking-[0.125px] outline-none placeholder:font-medium placeholder:text-(--k-composer-hint)"
              />
              <div className="absolute top-[5px] right-3 z-10 opacity-71">
                <IconButton
                  svg={pinned ? pinFilledSvg : pinSvg}
                  label={pinned ? t('unpinNote') : t('pinNote')}
                  size={34}
                  iconSize={24}
                  bare
                  className={cardButtonClass}
                  onClick={() => setPinned((p) => !p)}
                />
              </div>
            </div>
            {showBody && (
              <div
                className={`max-h-[60vh] min-h-[42px] overflow-y-auto px-4 pt-3 ${mixed ? 'pb-2' : 'pb-1'}`}
              >
                <EditorContent editor={editor} className="note-editor" />
              </div>
            )}
            {mode === 'list' && (
              <div className={`max-h-[60vh] overflow-y-auto ${mixed ? '' : 'pt-3'}`}>
                {!addItemsToBottom && addListRowButton}
                {displayedRows.map((row) => (
                  <ComposerListRow
                    key={row.key}
                    row={row}
                    dragging={dragRowKey === row.key}
                    canRemove={listRows.length > 1}
                    inputRefs={listInputRefs}
                    rowRefs={listRowRefs}
                    onDragStart={() => setDragRowKey(row.key)}
                    onText={(key, text, html) =>
                      commitRows(
                        listRowsRef.current.map((r) => (r.key === key ? { ...r, text, html } : r)),
                        `row:${key}`,
                      )
                    }
                    onEnter={splitListRow}
                    onBackspace={(key) => {
                      const row = listRowsRef.current.find((r) => r.key === key);
                      if (row && row.text !== '') {
                        mergeListRow(key);
                        return;
                      }
                      if (listRowsRef.current.length <= 1) return;
                      const idx = listRowsRef.current.findIndex((r) => r.key === key);
                      const prev = listRowsRef.current[idx - 1];
                      if (prev) {
                        focusRowRef.current = {
                          key: prev.key,
                          start: prev.text.length,
                          end: prev.text.length,
                        };
                      }
                      removeListRow(key);
                    }}
                    onRemove={removeListRow}
                    onActivate={trackRow}
                    onFormat={(key, command) => {
                      trackRow(key);
                      formatRow(command);
                    }}
                  />
                ))}
                {addItemsToBottom && addListRowButton}
              </div>
            )}

            <ReminderChip
              reminder={reminder}
              noteText={title.trim()}
              onDelete={() => setReminder(null)}
              picker={(close) => (
                <ReminderPicker
                  reminder={reminder}
                  onApply={setReminder}
                  onDelete={() => setReminder(null)}
                  onDone={close}
                  initialView="pick"
                />
              )}
            />
            <LabelChips
              labelIds={labelIds}
              onRemove={(labelId) => setLabelIds((ids) => ids.filter((x) => x !== labelId))}
            />

            {/* Keep's composer toolbar: 34px buttons on a 50px pitch in the
                editor's order (format, palette, remind, collaborator, image,
                more, undo, redo), "Fechar" 15px off the right edge. Its
                formatting bar floats above it, lined up with its button. */}
            <div className="relative my-1 flex items-center">
              {showFormatBar &&
                editor &&
                (mode === 'list' && (formatTarget === 'items' || !mixed) ? (
                  <ItemFormatBar state={itemFormat} onFormat={formatRow} className="left-2" />
                ) : (
                  <FormatBar editor={editor} className="left-2" />
                ))}
              <IconButton
                svg={formatSvg}
                label={t('editor:formattingOptions')}
                size={34}
                iconSize={18}
                bare
                // Keep formats list items too (COMP-02/03): the bar is live in
                // both modes.
                className={`${cardButtonClass} mx-2 ${showFormatBar ? 'bg-(--k-hover-strong) opacity-87' : ''}`}
                onClick={() => setShowFormatBar((v) => !v)}
              />
              <PalettePopover
                color={color}
                background={background}
                onColor={setColor}
                onBackground={setBackground}
                triggerClassName={`${cardButtonClass} mx-2`}
                triggerStyle={{ width: 34, height: 34 }}
                inComposer
              />
              <Popover.Root>
                <Popover.Trigger
                  aria-label={t('reminders:addReminder')}
                  data-tooltip={t('reminders:addReminder')}
                  className={`${cardButtonClass} mx-2`}
                  style={{ width: 34, height: 34 }}
                >
                  <Icon svg={addAlertSvg} size={18} />
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Positioner className="z-50" sideOffset={0} align="start">
                    <Popover.Popup data-composer-popover className="outline-none">
                      <ComposerReminderPop reminder={reminder} onChange={setReminder} />
                    </Popover.Popup>
                  </Popover.Positioner>
                </Popover.Portal>
              </Popover.Root>
              <IconButton
                svg={personAddSvg}
                label={t('sharing:collaborator')}
                size={34}
                iconSize={18}
                bare
                className={`${cardButtonClass} mx-2`}
                onClick={() => setShowShare(true)}
              />
              <IconButton
                svg={imageSvg}
                label={t('addImage')}
                size={34}
                iconSize={18}
                bare
                className={`${cardButtonClass} mx-2`}
                onClick={() => imageInputRef.current?.click()}
              />
              <input
                ref={imageInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/gif,image/webp"
                className="hidden"
                onChange={(e) => {
                  addImages(e.target.files);
                  e.target.value = '';
                }}
              />
              {(extras || reminder !== null) && (
                // Keep's composer offers Archive once the note has a reminder;
                // always offering it is an OpenKeep extra.
                <IconButton
                  svg={archiveSvg}
                  label={t('notes:archiveNote')}
                  size={34}
                  iconSize={18}
                  bare
                  className={`${cardButtonClass} mx-2`}
                  onClick={() => void save({ archive: true })}
                />
              )}
              <Menu.Root modal={false}>
                <Menu.Trigger
                  aria-label={t('more')}
                  data-tooltip={t('more')}
                  className={`${cardButtonClass} mx-2`}
                  style={{ width: 34, height: 34 }}
                >
                  <Icon svg={moreSvg} size={18} />
                </Menu.Trigger>
                <Menu.Portal>
                  {/* Keep's composer "More": label, drawing, checkboxes and a
                      greyed-out "Version history" (there is no note yet).
                      Throwing the draft away is an OpenKeep extra. */}
                  <Menu.Positioner className="z-50" sideOffset={0} align="start">
                    <Menu.Popup data-composer-popover className={keepMenuPopupClass}>
                      <Menu.Item
                        className={keepMenuItemClass}
                        onClick={() => setLabelPicker({ open: true, seed: '' })}
                      >
                        {labelIds.length > 0 ? t('labels:changeLabels') : t('labels:addLabel')}
                      </Menu.Item>
                      <Menu.Item className={keepMenuItemClass} onClick={addDrawing}>
                        {t('editor:addDrawing')}
                      </Menu.Item>
                      <Menu.Item className={keepMenuItemClass} onClick={toggleCheckboxes}>
                        {mode === 'list' ? t('editor:hideCheckboxes') : t('editor:showCheckboxes')}
                      </Menu.Item>
                      <Menu.Item
                        disabled
                        className={`${keepMenuItemClass} ${keepMenuDisabledClass}`}
                      >
                        {t('editor:versionHistory')}
                      </Menu.Item>
                      {/* Text and a checklist in one note: an OpenKeep extra (R13),
                          after Keep's items. */}
                      {extras && mode === 'text' && (
                        <Menu.Item className={keepMenuItemClass} onClick={addChecklistToDraft}>
                          {t('editor:addCheckboxes')}
                        </Menu.Item>
                      )}
                      {extras && mode === 'list' && !mixed && (
                        <Menu.Item className={keepMenuItemClass} onClick={addTextToDraft}>
                          {t('editor:addText')}
                        </Menu.Item>
                      )}
                      {extras && (
                        <Menu.Item
                          className={`${keepMenuItemClass} relative mt-1 before:absolute before:-top-0.5 before:right-3 before:left-3 before:h-px before:bg-(--outline-variant)`}
                          onClick={() => {
                            reset();
                            clearComposerDraft();
                            draftIdRef.current = null;
                          }}
                        >
                          {t('deleteNote')}
                        </Menu.Item>
                      )}
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
              <IconButton
                svg={undoSvg}
                label={t('editor:undo')}
                size={34}
                iconSize={18}
                bare
                className={`${cardButtonClass} mx-2`}
                disabled={!canUndo}
                onClick={() => runHistory('undo')}
              />
              <IconButton
                svg={redoSvg}
                label={t('editor:redo')}
                size={34}
                iconSize={18}
                bare
                className={`${cardButtonClass} mx-2`}
                disabled={!canRedo}
                onClick={() => runHistory('redo')}
              />
              <button
                type="button"
                onClick={() => void save()}
                className="mr-[15px] ml-auto rounded-[4px] px-6 py-2 font-display font-medium text-(--k-close-text) text-sm leading-5 tracking-[0.25px] outline-none hover:bg-(--k-close-hover) focus-visible:bg-(--k-close-hover)"
              >
                {t('common:close')}
              </button>
            </div>
            {mode === 'list' && <ListIndentTip rows={listRows.length} />}

            <ShareDialog
              open={showShare}
              onOpenChange={setShowShare}
              collaborators={draftCollaborators}
              isOwner
              onInvite={(email, role) =>
                setInvites((prev) =>
                  prev.some((i) => i.email === email) ? prev : [...prev, { email, role }],
                )
              }
              onRole={(userId, role) =>
                setInvites((prev) =>
                  prev.map((i) => (`pending:${i.email}` === userId ? { ...i, role } : i)),
                )
              }
              onRemove={(userId) =>
                setInvites((prev) => prev.filter((i) => `pending:${i.email}` !== userId))
              }
            />
            {notePicker && (
              <Popover.Root
                open
                onOpenChange={(o, details) => {
                  if (o) return;
                  setNotePicker(false);
                  returnCaretOnCancel(editor, details.reason);
                }}
              >
                <Popover.Trigger
                  className="absolute bottom-12 left-4 h-px w-px opacity-0"
                  aria-hidden
                  tabIndex={-1}
                />
                <Popover.Portal>
                  <Popover.Positioner className="z-50" sideOffset={2}>
                    <Popover.Popup
                      data-composer-popover
                      className="rounded-lg border border-(--outline-variant) bg-surface shadow-(--elevation-3)"
                    >
                      <NotePicker
                        excludeId={draftIdRef.current}
                        onPick={(target) => {
                          setNotePicker(false);
                          pickNoteLink(editor, target, t('editor:untitled'));
                        }}
                      />
                    </Popover.Popup>
                  </Popover.Positioner>
                </Popover.Portal>
              </Popover.Root>
            )}
            {labelPicker.open && (
              <Popover.Root
                open
                onOpenChange={(o, details) => {
                  if (o) return;
                  setLabelPicker({ open: false, seed: '' });
                  returnCaretOnCancel(editor, details.reason);
                }}
              >
                <Popover.Trigger
                  className="absolute bottom-12 left-4 h-px w-px opacity-0"
                  aria-hidden
                  tabIndex={-1}
                />
                <Popover.Portal>
                  <Popover.Positioner className="z-50" sideOffset={2}>
                    <Popover.Popup data-composer-popover className={labelPickerPopupClass}>
                      <LabelPicker
                        initialFilter={labelPicker.seed}
                        selectedIds={labelIds}
                        onToggle={(labelId, on) =>
                          setLabelIds((ids) =>
                            on ? [...new Set([...ids, labelId])] : ids.filter((x) => x !== labelId),
                          )
                        }
                      />
                    </Popover.Popup>
                  </Popover.Positioner>
                </Popover.Portal>
              </Popover.Root>
            )}
          </div>
        )}
      </div>
      <TemplatePickerDialog open={showTemplates} onOpenChange={setShowTemplates} />
    </div>
  );
}

interface ComposerListRowProps {
  row: ComposerRow;
  dragging: boolean;
  /** The last row keeps its close button hidden: a list is never empty here. */
  canRemove: boolean;
  inputRefs: React.RefObject<Map<string, HTMLDivElement>>;
  /** The row boxes the reorder animation measures. */
  rowRefs: React.RefObject<Map<string, HTMLElement>>;
  onDragStart: () => void;
  onText: (key: string, text: string, html: string) => void;
  /** Enter at the caret: the row splits there (a selection is taken out first). */
  onEnter: (key: string, start: number, end: number) => void;
  /** Backspace at the very start of the row. */
  onBackspace: (key: string) => void;
  onRemove: (key: string) => void;
  /** The caret or the selection is in this row now. */
  onActivate: (key: string) => void;
  onFormat: (key: string, command: ItemFormat) => void;
}

/**
 * One row of the composer's list. The checkbox is inert (nothing is checkable
 * before the note exists) — the handle beside it is not: it reorders the row,
 * the same gesture the editor's checklist uses once the note is real. The text
 * is the editor's rich item field, so formatting typed here arrives intact.
 */
function ComposerListRow({
  row,
  dragging,
  canRemove,
  inputRefs,
  rowRefs,
  onDragStart,
  onText,
  onEnter,
  onBackspace,
  onRemove,
  onActivate,
  onFormat,
}: ComposerListRowProps) {
  const { t } = useTranslation('notes');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const el = rootRef.current;
    const handle = handleRef.current;
    if (!el || !handle) return;
    const cleanups = [
      dropTargetForElements({ element: el, getData: () => ({ rowKey: row.key }) }),
      draggable({
        element: el,
        dragHandle: handle,
        getInitialData: () => ({ rowKey: row.key, composerRow: true }),
        onGenerateDragPreview: ({ nativeSetDragImage, location }) =>
          liftedRowPreview({ nativeSetDragImage, element: el, input: location.current.input }),
        onDragStart,
      }),
    ];
    return () => {
      for (const c of cleanups) c();
    };
  }, [row.key, onDragStart]);

  return (
    <div
      ref={(el) => {
        rootRef.current = el;
        if (el) rowRefs.current.set(row.key, el);
        else rowRefs.current.delete(row.key);
      }}
      // The editor's row (Keep's measurements): handle, box, text, delete.
      className={`group/crow relative flex min-h-[38px] flex-none items-start border-transparent border-y focus-within:border-(--k-list-row-focus) ${dragging ? 'opacity-0' : ''}`}
    >
      <button
        ref={handleRef}
        type="button"
        aria-label={t('editor:dragItem')}
        className="absolute top-[3px] left-0 flex h-6 w-6 cursor-move text-(--k-glyph) opacity-54"
        tabIndex={-1}
      >
        <Icon svg={dragSvg} size={24} />
      </button>
      <span className="absolute top-[7px] left-6 flex h-[18px] w-[18px] text-(--k-glyph) opacity-54">
        <Icon svg={uncheckedSvg} size={18} />
      </span>
      <RichItemField
        text={row.text}
        html={row.html}
        readOnly={false}
        checked={false}
        label={t('editor:listItemName')}
        fieldRef={(el) => {
          if (el) inputRefs.current.set(row.key, el);
          else inputRefs.current.delete(row.key);
        }}
        className="mt-[5px] mr-[45px] mb-[5px] ml-[53px] block min-h-[26px] min-w-0 flex-1 bg-transparent pb-[2px] font-text text-[14.6667px] text-on-surface leading-6 outline-none"
        onChange={(text, html) => onText(row.key, text, html)}
        onEnter={(start, end) => onEnter(row.key, start, end)}
        onSelect={() => onActivate(row.key)}
        onFocus={() => onActivate(row.key)}
        onKeyDown={(e) => {
          const command = itemFormatFromKey(e);
          if (command) {
            e.preventDefault();
            e.stopPropagation();
            onFormat(row.key, command);
            return;
          }
          if (e.key !== 'Backspace') return;
          const selection = itemSelection(e.currentTarget);
          if (selection?.start !== 0 || selection.end !== 0) return;
          if (row.text === '' && !canRemove) return;
          e.preventDefault();
          onBackspace(row.key);
        }}
      />
      {/* Keep offers the x even on the only row; Backspace keeps that row. */}
      <IconButton
        svg={closeSvg}
        label={t('editor:deleteItem')}
        size={26}
        iconSize={18}
        bare
        className="absolute top-1 right-3 inline-flex items-center justify-center rounded-full text-(--k-glyph) opacity-0 outline-none hover:bg-(--k-hover-strong) focus-visible:bg-(--k-hover-strong) focus-visible:opacity-100 group-focus-within/crow:opacity-100 group-hover/crow:opacity-100"
        onClick={() => onRemove(row.key)}
      />
    </div>
  );
}

/** The draft reminder picker inside an uncontrolled popover. */
function ComposerReminderPop({
  reminder,
  onChange,
}: {
  reminder: SetReminder | null;
  onChange: (r: SetReminder | null) => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <Popover.Close ref={closeRef} className="hidden" />
      <ReminderPicker
        reminder={reminder}
        onApply={onChange}
        onDelete={() => onChange(null)}
        onDone={() => closeRef.current?.click()}
      />
    </>
  );
}
