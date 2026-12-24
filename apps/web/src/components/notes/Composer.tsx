import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import noteStackSvg from '@material-symbols/svg-700/outlined/note_stack.svg?raw';
import type {
  AiListResult,
  Collaborator,
  ConvertRefusal,
  FullNote,
  InviteRole,
  NoteBackground,
  NoteColor,
  SetReminder,
} from '@openkeep/shared';
import {
  htmlToPlainText,
  isOnlyUrls,
  itemsToText,
  LIMITS,
  newId,
  positionsBetween,
  previewUrls,
  textToItems,
} from '@openkeep/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { EditorContent, useEditor } from '@tiptap/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import addAlertSvg from '../../assets/icons/add-alert.svg?raw';
import archiveSvg from '../../assets/icons/archive.svg?raw';
import autoAwesomeSvg from '../../assets/icons/auto-awesome.svg?raw';
import brushSvg from '../../assets/icons/brush.svg?raw';
import checkboxSvg from '../../assets/icons/check-box.svg?raw';
import deleteKeepSvg from '../../assets/icons/delete-48.svg?raw';
import imageSvg from '../../assets/icons/image.svg?raw';
import moreSvg from '../../assets/icons/more-vert.svg?raw';
import personAddSvg from '../../assets/icons/person-add.svg?raw';
import redoSvg from '../../assets/icons/redo.svg?raw';
import undoSvg from '../../assets/icons/undo.svg?raw';
import { useAi } from '../../hooks/use-ai.js';
import { useAttachmentMutations } from '../../hooks/use-attachment-mutations.js';
import { useBoardActions } from '../../hooks/use-board-actions.js';
import { useCardLinks } from '../../hooks/use-card-links.js';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { useExtras } from '../../hooks/use-extras.js';
import { useFileDrop } from '../../hooks/use-file-drop.js';
import { useFormatting } from '../../hooks/use-formatting.js';
import { useCopyToGoogleDocs, useGoogleIntegration } from '../../hooks/use-google.js';
import { useKeyScope } from '../../hooks/use-key-scope.js';
import { useLabelMutations } from '../../hooks/use-label-mutations.js';
import { useKeepCompact } from '../../hooks/use-layout.js';
import { type LimitNotices, useLimitNotices } from '../../hooks/use-limit-notices.js';
import { useLinkPreviews } from '../../hooks/use-link-previews.js';
import { useNoteMutations } from '../../hooks/use-note-mutations.js';
import { useIsOnline, useOfflineLocked } from '../../hooks/use-online.js';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { useTipBand } from '../../hooks/use-tip.js';
import { labelSuggestions } from '../../lib/ai-api.js';
import { setBodyLinks } from '../../lib/body-links.js';
import { focusBody, newBody, putBody } from '../../lib/body-state.js';
import {
  type ComposerSnapshot,
  createComposerHistory,
  dropComposerFuture,
  EMPTY_COMPOSER,
  recordComposerStep,
  redoComposer,
  undoComposer,
} from '../../lib/composer-history.js';
import type { DraftInvite } from '../../lib/drafts.js';
import { dropUnmade, invitedId, saveUnmade } from '../../lib/drafts.js';
import { newPageAddress } from '../../lib/drawing-pages.js';
import type { HistoryItem } from '../../lib/field-history.js';
import { labelsQuery } from '../../lib/labels-api.js';
import { moreBelowShadow, watchMoreBelow } from '../../lib/more-below.js';
import { noteKey } from '../../lib/note-keys.js';
import { CONVERT_REFUSED, noteMade } from '../../lib/note-mutation-defaults.js';
import { selectHasTemplates } from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { PAGE } from '../../lib/page.js';
import { checkPictures, pastedPictures, refusedPicture } from '../../lib/pictures.js';
import { sessionQuery, settingsQuery } from '../../lib/queries.js';
import { switchView } from '../../lib/switch-view.js';
import {
  chainFromCaret,
  NOTE_INPUT_RULES,
  noteExtensions,
  returnCaretOnCancel,
} from '../../lib/tiptap.js';
import { announce } from '../../stores/announcer.js';
import { clearBoardHistory } from '../../stores/board-history.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { Icon } from '../Icon.js';
import {
  cardButtonClass,
  headerButtonClass,
  IconButton,
  LockedIconButton,
  toolbarGapClass,
} from '../IconButton.js';
import { LabelChips } from '../labels/LabelChips.js';
import { LabelPicker, labelPickerPopupClass } from '../labels/LabelPicker.js';
import { SUGGEST_MIN_CHARS } from '../labels/LabelSuggestions.js';
import { keepMenuDisabledClass, keepMenuItemClass, keepMenuPopupClass } from '../menu-styles.js';
import { textButtonClass } from '../text-button.js';
import { MenuUnderButton, PanelUnderButton } from '../UnderButton.js';
import { AiListForm } from './AiListForm.js';
import { CaretHelp } from './CaretHelp.js';
import type { ChecklistHandle, ItemFormatState } from './ChecklistEditor.js';
import { ChecklistEditor } from './ChecklistEditor.js';
import { ChipRow } from './ChipRow.js';
import { CollaboratorButton } from './CollaboratorButton.js';
import { Collage } from './Collage.js';
import { byPosition, indentTipDue } from './checklist-logic.js';
import { DropCover } from './DropCover.js';
import { FormatBar, FormatOptionsButton, ItemFormatBar } from './FormatBar.js';
import { KeepShareBox, type PeopleChanges, type ShareBoxHandle } from './KeepShareBox.js';
import { OpenLinkPreviews } from './LinkPreviews.js';
import { PICTURE_ACTION } from './NoteImages.js';
import { NotePicker, pickNoteLink } from './NotePicker.js';
import { LockedPaletteButton, PalettePopover } from './PalettePopover.js';
import { PeopleDiscs } from './PeopleDiscs.js';
import { PictureInput } from './PictureInput.js';
import { pinGlyph } from './pin-glyph.js';
import { ReminderButton } from './ReminderButton.js';
import { ReminderChip } from './ReminderChip.js';
import { ReminderPicker } from './ReminderPicker.js';
import { ShareDialog } from './ShareDialog.js';
import { TemplatePickerDialog } from './TemplatePickerDialog.js';
import { TipBand } from './TipBand.js';
import { TitleField, type TitleHandle } from './TitleField.js';
import { VersionHistoryDialog } from './VersionHistoryDialog.js';

const EMPTY_BINDINGS: Record<string, (e: KeyboardEvent) => void> = {};
/** The collapsed bar's buttons are the header's, dimmed or not. */
const LOCKED_HEADER_GLYPH = 'text-(--k-header-icon)';

/** A list's rows for a draft, in this order: none ticked, none indented. */
function draftRows(texts: readonly { text: string; html: string }[]): HistoryItem[] {
  const positions = positionsBetween(null, null, texts.length);
  return texts.map(({ text, html }, i) => ({
    key: newId(),
    text,
    html,
    checked: false,
    indent: 0,
    position: positions[i]!,
  }));
}

const blankRows = () => draftRows([{ text: '', html: '' }]);
const hasWords = (rows: readonly HistoryItem[]) => rows.some((r) => r.text.trim() !== '');

/** The rows as the items a new note is created with, the blank ones too (Keep). */
const newItems = (rows: readonly HistoryItem[]) =>
  rows.map(({ key, text, html, checked, indent }) => ({ id: key, text, html, checked, indent }));

/** An image chosen before the note exists; uploaded once it does. */
interface PendingImage {
  key: string;
  file: File;
  url: string;
  width?: number;
  height?: number;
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
  const board = useBoardActions();
  const reminderM = useReminderMutations();
  const labelM = useLabelMutations();
  const attachmentM = useAttachmentMutations();
  const { inviteAll } = useCollaboratorMutations();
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
  /** The list's rows in their order, as its editor last left them. */
  const [listRows, setListRows] = useState<readonly HistoryItem[]>([]);
  const [completedCollapsed, setCompletedCollapsed] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [color, setColor] = useState<NoteColor>('default');
  const [background, setBackground] = useState<NoteBackground>('none');
  const [reminder, setReminder] = useState<SetReminder | null>(null);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  /** What the draft's own words link to: an address, or a label of it typed as `#label`. */
  const links = useCardLinks({ labelIds });
  // On the Reminders page every new note opens with Keep's default reminder,
  // and on a label's page with that label.
  const fromPage = (): { labelIds: string[]; reminder: SetReminder | null } => ({
    labelIds: defaultLabelIds ?? [],
    reminder: defaultReminder
      ? {
          remindAt: defaultReminder().toISOString(),
          rrule: null,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }
      : null,
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the opening sets it; the reminder may be changed or removed afterwards
  useEffect(() => {
    if (!expanded) return;
    const given = fromPage();
    if (given.labelIds.length > 0) {
      setLabelIds((ids) => [...new Set([...ids, ...given.labelIds])]);
    }
    if (given.reminder) setReminder(given.reminder);
  }, [expanded]);
  /** The note the draft became, while its version history is on screen. */
  const [historyOf, setHistoryOf] = useState<FullNote | null>(null);
  const [images, setImages] = useState<PendingImage[]>([]);
  const [invites, setInvites] = useState<DraftInvite[]>([]);
  /** The body's words as last mirrored, and the addresses whose preview was removed. */
  const [bodyText, setBodyText] = useState('');
  const [hiddenLinks, setHiddenLinks] = useState<string[]>([]);
  const previews = useLinkPreviews(
    previewUrls(bodyText, mode === 'list' ? listRows : [], hiddenLinks),
  );
  const [moreBelow, setMoreBelow] = useState(false);
  const attachScroll = useCallback(
    (node: HTMLDivElement) => watchMoreBelow(node, setMoreBelow),
    [],
  );
  const [showShare, setShowShare] = useState(false);
  const [labelPicker, setLabelPicker] = useState(false);
  const [notePicker, setNotePicker] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const extras = useExtras();
  // Keep shows the draft's people in the composer's own place; the extras, in
  // a dialog over the page.
  const onPeople = showShare && !extras;
  const shareBoxRef = useRef<ShareBoxHandle | null>(null);
  const shareButtonRef = useRef<HTMLButtonElement | null>(null);
  /**
   * Keep's offline composer (MATRIX OFF-03, OFF-04): closed, it opens for
   * nothing; open with something in it, it stays there, read-only, until the
   * connection is back; open and empty, it closes.
   */
  const online = useIsOnline();
  const offlineLocked = useOfflineLocked();
  const google = useGoogleIntegration();
  const copyToGoogleDocs = useCopyToGoogleDocs();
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
  const moveCheckedToBottom = settings?.moveCheckedToBottom ?? true;

  const tips = useTipBand(expanded);
  const itemsMove = expanded && mode === 'list' && !offlineLocked;
  useLayoutEffect(() => {
    if (settings && itemsMove && indentTipDue(listRows, settings.moveCheckedToBottom)) {
      tips.raise('list-indent');
    }
  }, [settings, itemsMove, listRows, tips.raise]);

  // While composing, block grid/base shortcuts entirely (same as the editor
  // modal) — an open composer is an editing surface, not the board.
  useKeyScope('editor', EMPTY_BINDINGS, expanded);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const formatting = useFormatting(rootRef, 'body', expanded && !offlineLocked && !onPeople);
  const collapsedRef = useRef<HTMLInputElement | null>(null);
  /** Whether the closed composer's field takes the focus, or only the next Tab goes on from it. */
  const refocusCollapsedRef = useRef<false | 'field' | 'past'>(false);
  const newNoteImageRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const titleRef = useRef<TitleHandle | null>(null);

  // ------------------------------------------------------------- list rows
  const checklistRef = useRef<ChecklistHandle | null>(null);
  const listRowsRef = useRef(listRows);
  /** The row a new list opens with the caret in, once it is on screen. */
  const focusRowRef = useRef<{ key: string; caret: number } | null>(null);
  useLayoutEffect(() => {
    const req = focusRowRef.current;
    if (!req || !checklistRef.current) return;
    focusRowRef.current = null;
    checklistRef.current.focusItem(req.key, req.caret);
  });
  const putRows = (rows: readonly HistoryItem[]) => {
    listRowsRef.current = rows;
    setListRows(rows);
  };
  const [itemFormat, setItemFormat] = useState<ItemFormatState | null>(null);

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

  /** Rows changed by the user: one step of the history. */
  const recordRows = (items: readonly HistoryItem[], groupKey: string | null) => {
    const rows = [...items].sort(byPosition);
    putRows(rows);
    lastSurfaceRef.current = 'fields';
    historyRef.current = recordComposerStep(
      historyRef.current,
      { ...historyRef.current.present, mode, mixed, rows },
      groupKey,
      Date.now(),
    );
    syncHistory();
  };

  // Draft mirror: the note id is fixed as the composer opens, so a create that
  // never lands can be replayed (or deduped via 409) at next boot.
  const draftIdRef = useRef<string | null>(null);
  /** The draft on screen; once it has closed, `kept` is the note it became. */
  const draftRef = useRef<{ kept?: string }>({});
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const [draftTick, setDraftTick] = useState(0);

  const limitsRef = useRef<LimitNotices | null>(null);
  const editor = useEditor(
    {
      // `[[` links out of a note that does not exist yet, which is fine: the
      // link points at its target, and nothing points back until this one lands.
      extensions: noteExtensions(t('takeANote'), () => setNotePicker(true), {
        markdownPaste: extras,
        onFull: (full) => limitsRef.current?.text(full),
      }),
      // The markdown extension owns pasted plain text end to end; StarterKit's
      // own paste rules are looser (they italicize `2 * 3 * 4`) and would fire
      // on the text this one deliberately leaves alone.
      enableInputRules: extras && NOTE_INPUT_RULES,
      enablePasteRules: false,
      editorProps: {
        // ProseMirror's contenteditable has no implicit role; name it so the
        // expanded body stays the same "Take a note…" control as the collapsed row.
        attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': t('takeANote') },
      },
      onUpdate: ({ transaction }) => {
        setDraftTick((n) => n + 1);
        lastSurfaceRef.current = 'body';
        // Typing after an undo makes the undone step unreachable.
        if (isHistoryTransaction(transaction)) return;
        historyRef.current = dropComposerFuture(historyRef.current);
        syncHistory();
      },
    },
    [extras],
  );

  useEffect(() => {
    if (editor) setBodyLinks(editor, links);
  }, [editor, links]);

  // Mirror the in-progress draft (trailing 300 ms), under the id its note will
  // have. Emptied, it is forgotten; closed, it waits for the note to be made.
  // biome-ignore lint/correctness/useExhaustiveDependencies: draftTick re-arms the mirror when the TipTap body (non-React state) changes
  useEffect(() => {
    if (!expanded) return;
    draftIdRef.current ??= m.newNoteId();
    const id = draftIdRef.current;
    const timer = setTimeout(() => {
      const bodyHtml = showBody && editor && !editor.isEmpty ? editor.getHTML() : '';
      const rows = mode === 'list' ? listRows : [];
      setBodyText(htmlToPlainText(bodyHtml));
      if (title.trim() === '' && bodyHtml === '' && !hasWords(rows)) {
        dropUnmade(id);
        return;
      }
      saveUnmade({
        note: {
          id,
          type: mode,
          title: title.trim(),
          bodyHtml,
          items: newItems(rows),
          pinned,
          color,
          background,
          hiddenLinks,
          completedCollapsed,
        },
        labelIds,
        reminder,
        invites,
        openIn: PAGE,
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
    hiddenLinks,
    completedCollapsed,
    draftTick,
    editor,
    m.newNoteId,
  ]);

  const reset = () => {
    limitsRef.current?.clear();
    setAiList(null);
    setExpanded(false);
    setMode('text');
    setMixed(false);
    setTitle('');
    editor?.commands.clearContent();
    putRows([]);
    setCompletedCollapsed(false);
    historyRef.current = createComposerHistory();
    syncHistory();
    setItemFormat(null);
    formatting.restart('body');
    setPinned(false);
    setColor('default');
    setBackground('none');
    setReminder(null);
    setLabelIds([]);
    setInvites([]);
    setBodyText('');
    setHiddenLinks([]);
    setImages((prev) => {
      for (const img of prev) URL.revokeObjectURL(img.url);
      return [];
    });
    setShowShare(false);
    setLabelPicker(false);
    draftRef.current = {};
    clearBoardHistory();
  };
  // The board's undo starts over with a new note (Keep).
  useEffect(() => {
    if (expanded) clearBoardHistory();
  }, [expanded]);

  const putLabel = (labelId: string, on: boolean) =>
    setLabelIds((ids) => (on ? [...new Set([...ids, labelId])] : ids.filter((x) => x !== labelId)));
  /** The label may only be ready once the draft has closed: it then goes on the note it became. */
  const createLabel = async (path: string) => {
    const draft = draftRef.current;
    const label = await labelM.createPath(path);
    if (!label) return;
    if (draft === draftRef.current) putLabel(label.id, true);
    else if (draft.kept) {
      labelM.setNoteLabel.mutate({ noteId: draft.kept, labelId: label.id, on: true });
    }
  };

  /** Whether closing now keeps a note. A reminder alone is content to Keep. */
  const hasContent = () =>
    title.trim() !== '' ||
    (showBody && editor !== null && !editor.isEmpty) ||
    (mode === 'list' && hasWords(listRows)) ||
    images.length > 0 ||
    reminder !== null;

  /** The draft as the note it would make. */
  const draftNow = () => ({
    type: mode,
    title: title.trim(),
    bodyHtml: showBody && editor && !editor.isEmpty ? editor.getHTML() : '',
    items: mode === 'list' ? newItems(listRows) : [],
    pinned,
    color,
    background,
    hiddenLinks,
    completedCollapsed,
    labelIds,
    files: images.map((img) => img.file),
    reminder,
    invites,
  });
  type Draft = ReturnType<typeof draftNow>;

  /**
   * Makes the note of a draft; null when the server refused it, which the
   * outbox says. Its pictures (DECISIONS #63) and labels are queued behind it
   * at once, so none of it is lost to a reload or a closed browser; the rest is
   * given to it when the server has it, at first or on a "Retry".
   */
  const makeNote = (id: string, draft: Draft) => {
    const { hiddenLinks, completedCollapsed, labelIds, files, reminder, invites, ...content } =
      draft;
    const note = {
      id,
      ...content,
      ...(hiddenLinks.length > 0 ? { hiddenLinks } : {}),
      ...(completedCollapsed ? { completedCollapsed } : {}),
    };
    saveUnmade({ note, labelIds, reminder, invites });
    const creating = m.create.mutateAsync(note);
    for (const file of files) attachmentM.upload.mutate({ noteId: id, file });
    for (const labelId of labelIds) labelM.setNoteLabel.mutate({ noteId: id, labelId, on: true });
    void noteMade(queryClient, id).then(() => applyRest(id, draft));
    return creating.catch(() => null);
  };

  /** What only a note the server has, and not in the Trash, can be given. */
  const applyRest = (id: string, { reminder, invites }: Draft) => {
    dropUnmade(id);
    if (reminder) reminderM.set.mutate({ noteId: id, body: reminder });
    inviteAll(id, invites);
  };

  /**
   * Closes the composer, keeping the draft as a note when there is anything to
   * keep. `onKept` hears the new note's id (or `null` when nothing was kept) as
   * soon as the note is in the cache, before the server has answered.
   */
  const save = async ({
    archive = false,
    trash = false,
    people = invites,
    onKept,
  }: {
    archive?: boolean;
    trash?: boolean;
    people?: DraftInvite[];
    onKept?: (id: string | null) => void;
  } = {}): Promise<FullNote | null> => {
    // Snapshot the draft: reset() runs before the create resolves.
    const draft = { ...draftNow(), invites: people };
    const kept = hasContent();
    // Reuse the mirrored draft id so the queued create and the draft agree.
    const id = draftIdRef.current ?? m.newNoteId();
    draftIdRef.current = null;
    if (kept) draftRef.current.kept = id;
    reset();

    // Keep closes an empty composer without a word: no note, no snackbar.
    if (!kept) {
      dropUnmade(id);
      onKept?.(null);
      return null;
    }

    const making = makeNote(id, trash ? { ...draft, reminder: null, invites: [] } : draft);
    onKept?.(id);
    if (archive || trash) {
      // The note is in the cache a microtask after it was asked for.
      await null;
      const made = queryClient.getQueryData(notesQuery.queryKey)?.filter((n) => n.id === id) ?? [];
      if (archive) board.archive(made);
      else board.trash(made, () => applyRest(id, draft));
    }
    const note = await making;
    if (note && !archive && !trash) suggestLabel(id, draft);
    return note;
  };

  /** Keep's copy of a draft: not pinned, no reminder and nobody else. The draft stays open. */
  const copyDraft = () => {
    const id = m.newNoteId();
    const draft = draftNow();
    void makeNote(id, {
      ...draft,
      items: draft.items.map((item) => ({ ...item, id: newId() })),
      ...{ pinned: false, reminder: null, invites: [] },
    });
    showSnack({
      message: t('notesCreated', { count: 1 }),
      actionLabel: t('common:undo'),
      onAction: () => board.unmake([id]),
    });
  };

  /**
   * Keep has a note from the first words on, with a history and to make a
   * Google Doc of. Here the draft becomes one first, and goes on in its editor.
   */
  const openAsNote = (id: string) =>
    navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, note: id }),
      resetScroll: false,
    });
  const showDraftHistory = async () => {
    const note = await save();
    if (note) setHistoryOf(note);
  };
  const sendToGoogleDocs = () =>
    void save({
      onKept: (id) => {
        if (!id) return;
        void openAsNote(id);
        void copyToGoogleDocs([id]);
      },
    });
  const limits = useLimitNotices({
    copyToGoogleDocs: google.available ? sendToGoogleDocs : undefined,
    deleteChecked: () => checklistRef.current?.deleteChecked(),
    announce,
  });
  limitsRef.current = limits;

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
    const rows = draftRows(result.items.map((text) => ({ text, html: '' })));
    putRows(rows);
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
    body: showBody ? editor?.state : undefined,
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
    putRows(snapshot.rows);
    // The body only comes back with a switch: typing in it is TipTap's to undo.
    if (editor && (live.mode !== snapshot.mode || live.mixed !== snapshot.mixed)) {
      if (snapshot.body) putBody(editor, snapshot.body);
      else newBody(editor, snapshot.bodyHtml);
    }
    if (snapshot.mode === 'text') {
      focusBodyRef.current = true;
    } else if (live.mode === 'list') {
      checklistRef.current?.restore(snapshot.rows);
    } else {
      const last = snapshot.rows.at(-1);
      if (last) focusRowRef.current = { key: last.key, caret: last.text.length };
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
      // A text that is back brings its own history, which has the next step.
      lastSurfaceRef.current = next.present.mode === 'text' ? 'body' : 'fields';
      return true;
    };
    for (const run of lastSurfaceRef.current === 'body' ? [body, fields] : [fields, body]) {
      if (run()) return;
    }
  };
  const canUndo = historyDepth.undo > 0 || (showBody && (editor?.can().undo() ?? false));
  const canRedo = historyDepth.redo > 0 || (showBody && (editor?.can().redo() ?? false));

  const startList = () => {
    const before = expanded ? liveSnapshot() : EMPTY_COMPOSER;
    const rows = blankRows();
    setMode('list');
    setMixed(false);
    putRows(rows);
    // Keep: Undo is live right after "New list", and takes the composer back
    // to "Take a note…".
    if (!expanded) historyRef.current = createComposerHistory();
    recordSwitch(before, { ...before, mode: 'list', mixed: false, rows });
    // Keep says so even for a fresh list: "Text note converted to list note".
    announce(t('editor:convertedToList'));
    // Keep opens a new list with the caret already in its first item.
    focusRowRef.current = { key: rows[0]!.key, caret: 0 };
    setExpanded(true);
  };

  const openDrawing = (id: string, isNew?: true) =>
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({
        ...old,
        note: id,
        new: isNew,
        ...newPageAddress(),
      }),
      resetScroll: false,
    });
  /** The note is there from the start, under the drawing editor (Keep). */
  const drawOn = (draft: Draft) => {
    const id = m.newNoteId();
    void makeNote(id, draft);
    openDrawing(id, true);
  };
  // Keep's "New note with drawing".
  const startDrawing = () => drawOn({ ...draftNow(), ...fromPage() });
  // Keep's "Add drawing" in the composer's menu: the draft is a note from then on.
  const addDrawing = () => {
    const draft = draftNow();
    void save({ onKept: (id) => (id ? openDrawing(id) : drawOn(draft)) });
  };

  // Keep's "Show checkboxes" turns the draft's lines into list items, and
  // "Hide checkboxes" turns the items back into lines.
  // Formatting crosses both ways (COMP-02): paragraphs and headings become
  // items with their marks, and back.
  const toggleCheckboxes = ({ byKey = false } = {}) => {
    const before = liveSnapshot();
    // Nothing is cut to make it fit: the draft stays as it is (Keep).
    const refuse = (code: ConvertRefusal) => showSnack({ message: t(CONVERT_REFUSED[code]) });
    if (mode === 'text') {
      const { items, refused } = textToItems(before.bodyHtml);
      if (refused) return refuse(refused);
      const rows = items.length > 0 ? draftRows(items) : blankRows();
      if (editor) newBody(editor, '');
      putRows(rows);
      setMode('list');
      setMixed(false);
      recordSwitch(before, { mode: 'list', mixed: false, rows, bodyHtml: '' });
      // From the menu the focus stays on its button (Keep).
      const last = rows.at(-1)!;
      if (byKey) focusRowRef.current = { key: last.key, caret: last.text.length };
      if (byKey) announce(t('editor:checkboxesShown'));
      announce(t('editor:convertedToList'));
    } else {
      // The completed items go along: Keep asks about them in an open note only.
      const { bodyHtml, refused } = itemsToText(
        { bodyHtml: before.bodyHtml, items: [...before.rows].sort(byPosition) },
        { bullets: extras, checkedLast: moveCheckedToBottom },
      );
      if (refused) return refuse(refused);
      putRows([]);
      setMode('text');
      setMixed(false);
      if (editor) newBody(editor, bodyHtml);
      recordSwitch(before, { mode: 'text', mixed: false, rows: [], bodyHtml });
      if (byKey) announce(t('editor:checkboxesHidden'));
      announce(t('editor:convertedToText'));
      // The item that had the caret is gone.
      focusBodyRef.current = byKey;
    }
  };

  /** "Add checkboxes" (R13 extra): a checklist under the draft's text. */
  const addChecklistToDraft = () => {
    const before = liveSnapshot();
    const rows = blankRows();
    putRows(rows);
    setMode('list');
    setMixed(true);
    recordSwitch(before, { ...before, mode: 'list', mixed: true, rows });
    focusRowRef.current = { key: rows[0]!.key, caret: 0 };
  };

  /** "Add text" (R13 extra): a text field above the draft's checklist. */
  const addTextToDraft = () => {
    const before = liveSnapshot();
    setMixed(true);
    recordSwitch(before, { ...before, mixed: true });
    focusBodyRef.current = true;
  };

  /** Pictures picked, dropped or pasted (MATRIX PIC-01); answers how many went in. */
  const addImages = async (files: Iterable<File>): Promise<number> => {
    const { pictures, refused } = await checkPictures(files);
    if (refused) showSnack({ message: refusedPicture() });
    if (pictures.length === 0) return 0;
    const added = pictures.map(({ file, size }) => ({
      key: crypto.randomUUID(),
      file,
      url: URL.createObjectURL(file),
      ...size,
    }));
    setImages((prev) => [...prev, ...added]);
    setExpanded(true);
    return added.length;
  };

  const takesFiles = useFileDrop({
    element: rootRef,
    layer: 'board',
    main: true,
    enabled: !offlineLocked,
    onFiles: (files) => {
      setExpanded(true);
      void addImages(files);
    },
  });

  const removeImage = (key: string) =>
    setImages((prev) => {
      const hit = prev.find((i) => i.key === key);
      if (hit) URL.revokeObjectURL(hit.url);
      return prev.filter((i) => i.key !== key);
    });

  /** "Remove" on link previews: they stay off this note, with Undo (Keep). */
  const removePreviews = (urls: string[]) => {
    const before = hiddenLinks;
    const draftId = draftIdRef.current;
    setHiddenLinks([...before, ...urls].slice(-LIMITS.hiddenLinksMax));
    showSnack({
      message: t('linkPreviewsRemoved', { count: urls.length }),
      actionLabel: t('common:undo'),
      onAction: () => {
        // The draft may have become a note meanwhile.
        if (draftIdRef.current === draftId) setHiddenLinks(before);
        else if (draftId) m.patchContent.mutate({ id: draftId, patch: { hiddenLinks: before } });
      },
    });
  };

  useEffect(() => {
    editor?.setEditable(!offlineLocked, false);
  }, [editor, offlineLocked]);

  // Keep closes an empty composer when the connection goes, the focus staying
  // on its field; one with something in it waits, open, for the connection.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the drop closes it
  useEffect(() => {
    if (!offlineLocked || !expanded || hasContent()) return;
    if (rootRef.current?.contains(document.activeElement)) refocusCollapsedRef.current = 'field';
    void save();
  }, [offlineLocked]);

  // Click-away saves (Keep behavior). Popover portals live outside the root,
  // so ignore clicks inside any [data-composer-popover]; modal dialogs cover
  // the page entirely, so the listener stands down while one is open.
  useEffect(() => {
    if (!expanded || showShare || offlineLocked) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (rootRef.current?.contains(target)) return;
      if (target.closest('[data-composer-popover], [data-snackbars]')) return;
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
    collapsedRef.current?.focus({ preventScroll: true });
    if (refocusCollapsedRef.current === 'past') collapsedRef.current?.blur();
    refocusCollapsedRef.current = false;
  }, [expanded]);

  // Keyboard shortcuts: c → compose note, l → compose list.
  useEffect(() => {
    const onCompose = (e: Event) => {
      if (offlineLocked) return;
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

  /** The text takes the caret once it is on screen. */
  const focusBodyRef = useRef(false);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    if (expanded && modeRef.current === 'text' && editor) focusBody(editor, 'end');
  }, [expanded, editor]);
  useLayoutEffect(() => {
    if (!focusBodyRef.current || !editor) return;
    focusBodyRef.current = false;
    focusBody(editor, 'end');
  });

  // Object URLs outlive React state, so revoke whatever is left on unmount.
  const imagesRef = useRef(images);
  imagesRef.current = images;
  useEffect(
    () => () => {
      for (const img of imagesRef.current) URL.revokeObjectURL(img.url);
    },
    [],
  );

  /** Closed with "Close" or Ctrl+Enter, or with its people discarded: the focus stays on it (Keep). */
  const leaveComposer = (people = invites) => {
    refocusCollapsedRef.current = 'field';
    void save({ people });
  };

  const isDefaultColor = color === 'default';
  // Keep offers what is done to a note while the draft holds one, and takes it
  // back when the words are taken out again (keep.google.com, 2026-12-22).
  const worded =
    title.trim() !== '' || (showBody && bodyText !== '') || (mode === 'list' && hasWords(listRows));
  const holdsNote = worded || images.length > 0 || reminder !== null;
  // Offering Archive on an untouched composer too is an OpenKeep extra.
  const offersArchive = extras || holdsNote;
  // Nothing but pictures, or but links with a preview: the toolbar gives up its
  // margins, as on that note's card and in its editor (MATRIX CARD-13, CARD-17).
  const tightToolbar =
    mode === 'text' &&
    labelIds.length === 0 &&
    (images.length > 0
      ? !worded && !reminder && invites.length === 0
      : previews.length > 0 &&
        isOnlyUrls(
          bodyText,
          previews.map((preview) => preview.url),
        ));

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
      userId: invitedId(inv.email),
      email: inv.email,
      name: inv.email,
      role: inv.role,
    })),
  ];

  /** The draft's invitations once people were added and taken off. */
  const withPeople = (
    { added, removed }: PeopleChanges,
    role: InviteRole = 'collaborator',
  ): DraftInvite[] => {
    const left = invites.filter((i) => !removed.includes(invitedId(i.email)));
    const joining = added.filter((email) => left.every((i) => i.email !== email));
    return [...left, ...joining.map((email) => ({ email, role }))];
  };
  const openShare = () => {
    if (extras) return setShowShare(true);
    const root = rootRef.current;
    const draft = draftRef.current;
    root?.style.setProperty('--sheet-top', `${root.getBoundingClientRect().top}px`);
    switchView(root, {
      // The draft may have closed meanwhile.
      show: () => {
        if (draft !== draftRef.current) return;
        setShowShare(true);
        formatting.restart(null);
      },
      shown: () => shareBoxRef.current?.focusTarget()?.focus({ preventScroll: true }),
    });
  };
  const closeShare = () =>
    switchView(rootRef.current, {
      show: () => setShowShare(false),
      settled: () => shareButtonRef.current?.focus(),
    });

  return (
    // Keep's composer keeps 16px off the page's edges until it reaches 600px,
    // and sits 32px under the header. Below 600px it is 16px and 8px, and never
    // narrower than a card: where that does not fit it starts at the rail.
    <div
      className={`mx-auto max-w-[600px] ${
        compact
          ? 'mt-4 mb-2 w-[calc(100%-16px)] min-w-(--note-min-w)'
          : 'mt-8 mb-4 w-[calc(100%-32px)]'
      }`}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: shortcuts bubble up from the inner inputs */}
      <div
        ref={rootRef}
        data-no-marquee
        data-note-color={color}
        className={`group/composer relative rounded-lg border ${
          // Offline the open composer drops back to the closed one's shadow (Keep).
          expanded && !offlineLocked
            ? 'shadow-(--k-composer-open-shadow)'
            : 'shadow-(--k-composer-shadow)'
          // The draft stays as it is under its people, out of sight.
        } ${onPeople ? '[&>:not([data-people])]:hidden' : ''}`}
        style={{
          background: `var(--note-${color})`,
          borderColor: isDefaultColor ? 'var(--outline)' : 'transparent',
        }}
        // Before the text's own editor, which takes these two keys even when its
        // history has nothing to give.
        onKeyDownCapture={(e) => {
          const key = expanded && !offlineLocked && !onPeople ? noteKey(e) : null;
          if (key !== 'undo' && key !== 'redo') return;
          const target = e.target as HTMLElement;
          // The title keeps its own native undo, as does a field of a menu.
          if (target.tagName === 'TEXTAREA' || !e.currentTarget.contains(target)) return;
          if (
            editor?.view.dom.contains(target) &&
            (key === 'undo' ? editor.can().undo() : editor.can().redo())
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          runHistory(key);
        }}
        onPasteCapture={(e) => {
          const pictures = expanded && !offlineLocked && !onPeople ? pastedPictures(e) : [];
          if (pictures.length > 0) void addImages(pictures);
        }}
        onKeyDown={(e) => {
          if (offlineLocked) return;
          const key = expanded ? noteKey(e) : null;
          if (onPeople) {
            // A question over the people has keys of its own.
            if (!e.currentTarget.contains(e.target as Node)) return;
            if (key !== 'close' && key !== 'save') return;
            e.preventDefault();
            // Or the question this Escape brings up would take it for its own.
            e.stopPropagation();
            if (e.key === 'Escape') {
              // Keep only leaves the field when there is nothing to lose.
              if (!shareBoxRef.current?.ask()) (e.target as HTMLElement).blur();
            } else if (key === 'save') {
              shareBoxRef.current?.save();
            } else {
              // Ctrl+Enter ends the draft as well, the people just lined up in it.
              shareBoxRef.current?.save((changes) => leaveComposer(withPeople(changes)));
            }
          } else if (key === 'close') {
            e.preventDefault();
            leaveComposer();
            // Escape gives the focus back to the page (Keep).
            if (e.key === 'Escape') refocusCollapsedRef.current = 'past';
          } else if (key === 'list') {
            e.preventDefault();
            toggleCheckboxes({ byKey: true });
          } else if (key === 'clearFormatting') {
            e.preventDefault();
            editor?.chain().focus().unsetAllMarks().clearNodes().run();
          } else if (key === 'toolbar') {
            e.preventDefault();
            toolbarRef.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
          } else if (key === 'save') {
            // The draft is on this device already; the note is made when it closes.
            e.preventDefault();
          }
        }}
      >
        <DropCover shown={takesFiles} color={color} small={!expanded} />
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
              hidden={offlineLocked}
              className="pointer-events-none absolute top-0 left-0 bg-(--hint-bg) px-4 pt-3 font-display text-(--k-composer-hint) text-base leading-[22.08px] group-focus-within/hint:bg-transparent"
              style={{ '--hint-bg': `var(--note-${color})` } as React.CSSProperties}
            >
              {t('takeANote')}
            </div>
            <input
              ref={collapsedRef}
              type="text"
              aria-label={t('takeANote')}
              aria-disabled={offlineLocked || undefined}
              className="h-[44px] w-full bg-transparent px-4 pt-3 pb-[10px] font-display text-base text-on-surface leading-[22px] outline-none"
              onClick={() => {
                if (!offlineLocked) setExpanded(true);
              }}
              onKeyDown={(e) => {
                if (offlineLocked) return;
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
              {offlineLocked ? (
                // Keep's own names for them while there is no connection.
                <>
                  <LockedIconButton
                    svg={checkboxSvg}
                    label={t('newListUnavailable')}
                    size={48}
                    iconSize={24}
                    glyphClass={LOCKED_HEADER_GLYPH}
                  />
                  <LockedIconButton
                    svg={brushSvg}
                    label={t('drawingUnavailable')}
                    size={48}
                    iconSize={24}
                    glyphClass={LOCKED_HEADER_GLYPH}
                  />
                  <LockedIconButton
                    svg={imageSvg}
                    label={t('imageUploadsUnavailable')}
                    size={48}
                    iconSize={24}
                    glyphClass={LOCKED_HEADER_GLYPH}
                  />
                </>
              ) : (
                <>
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
                </>
              )}
            </div>
            <PictureInput inputRef={newNoteImageRef} onPick={addImages} />
          </div>
        ) : aiList === 'asking' ? (
          <AiListForm onDrafted={applyAiList} onCancel={() => reset()} />
        ) : (
          <div className="relative flex flex-col">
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
                    if (draftIdRef.current) dropUnmade(draftIdRef.current);
                    reset();
                  }}
                >
                  {t('ai:discard')}
                </button>
              </div>
            )}
            {/* Keep scrolls the draft as one, chips and previews included, past
                600px of it; the toolbar stays under it. */}
            <div ref={attachScroll} className="max-h-[600px] overflow-y-auto">
              <div className="relative">
                {/* Keep's expanded composer hangs the pin 5px down and 12px in
                    from its corner, over the full-width title or over the
                    pictures above it, and gives it the keyboard before them. */}
                {/* It dims a step further while the pointer is over the note. */}
                <div className="absolute top-[5px] right-3 z-10 compact:right-[7px] opacity-71 transition-opacity duration-[218ms] ease-in group-hover/composer:opacity-54">
                  {offlineLocked ? (
                    <LockedIconButton
                      svg={pinGlyph(pinned, images.length > 0)}
                      label={pinned ? t('unpinNote') : t('pinNote')}
                      iconSize={24}
                    />
                  ) : (
                    <IconButton
                      svg={pinGlyph(pinned, images.length > 0)}
                      label={pinned ? t('unpinNote') : t('pinNote')}
                      size={34}
                      iconSize={24}
                      bare
                      className={cardButtonClass}
                      onClick={() => setPinned((p) => !p)}
                    />
                  )}
                </div>
                {images.length > 0 && (
                  <div className="overflow-hidden rounded-t-[7px]">
                    <Collage pictures={images}>
                      {(img, image) => (
                        <>
                          <img
                            {...image}
                            src={img.url}
                            alt={t('imageAlt', {
                              count: images.length,
                              index: images.indexOf(img) + 1,
                            })}
                          />
                          {/* The open note's own control (MEDIA-07). */}
                          {!offlineLocked && (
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
                          )}
                        </>
                      )}
                    </Collage>
                  </div>
                )}
                <div className="flex items-start">
                  <TitleField
                    handleRef={titleRef}
                    defaultValue={title}
                    onChange={(value) => {
                      setTitle(value);
                      limits.title(value.length);
                    }}
                    // Offline Keep takes the hints away along with the typing.
                    placeholder={offlineLocked ? '' : t('title')}
                    label={t('title')}
                    readOnly={offlineLocked}
                    links={links}
                    onFocus={() => {
                      if (!offlineLocked) limits.titleCaret(title.length);
                    }}
                    onBlur={() => limits.titleCaret(null)}
                    onLeave={() => {
                      if (mode === 'list' && !mixed) checklistRef.current?.enter();
                      else if (editor) focusBody(editor, 'start');
                    }}
                    className="px-4 font-display text-[20px] text-on-surface placeholder:font-medium placeholder:text-(--k-composer-hint)"
                    // The hint and the words are spaced differently, because Keep
                    // draws the hint as a layer of its own.
                    hintClassName="pt-4 pb-px leading-6 tracking-[0.125px]"
                    wordsClassName="pt-4 leading-[25px] tracking-[0.285714px]"
                  />
                </div>
                {showBody && (
                  <div className={`min-h-[42px] px-4 pt-3 ${mixed ? 'pb-2' : 'pb-1'}`}>
                    <EditorContent editor={editor} className="note-editor" />
                  </div>
                )}
                {mode === 'list' && (
                  <div className={mixed ? '' : 'pt-3'}>
                    <ChecklistEditor
                      noteId={null}
                      items={listRows}
                      collapsed={completedCollapsed}
                      onCollapse={setCompletedCollapsed}
                      readOnly={offlineLocked}
                      offlineLocked={offlineLocked}
                      moveCheckedToBottom={moveCheckedToBottom}
                      addItemsToBottom={settings?.addItemsToBottom ?? true}
                      handleRef={checklistRef}
                      onStep={recordRows}
                      onFormatState={setItemFormat}
                      announce={announce}
                      limits={limits}
                      labels={links.labels}
                    />
                  </div>
                )}

                {/* Empty, it still makes room for the formatting bar (Keep). */}
                {(reminder ||
                  labelIds.length > 0 ||
                  invites.length > 0 ||
                  (formatting.open && !offlineLocked)) && (
                  <ChipRow>
                    <ReminderChip
                      reminder={reminder}
                      noteText={title.trim()}
                      locked={offlineLocked}
                      onDelete={() => setReminder(null)}
                      picker={(close) => (
                        <ReminderPicker reminder={reminder} onApply={setReminder} onDone={close} />
                      )}
                    />
                    <LabelChips
                      labelIds={labelIds}
                      onRemove={offlineLocked ? undefined : (labelId) => putLabel(labelId, false)}
                    />
                    <PeopleDiscs
                      people={draftCollaborators.slice(session ? 1 : 0)}
                      onOpen={offlineLocked ? undefined : openShare}
                    />
                  </ChipRow>
                )}
                <OpenLinkPreviews
                  previews={previews}
                  announce={announce}
                  onRemove={offlineLocked ? undefined : removePreviews}
                  inComposer
                />
              </div>
            </div>

            {/* Keep's composer toolbar: 34px buttons on a 50px pitch in the
                editor's order (format, palette, remind, collaborator, image,
                more, undo, redo), "Fechar" 15px off the right edge, on a row of
                its own where the two do not fit one. Its formatting bar floats
                above it, lined up with its button. */}
            {offlineLocked ? (
              <OfflineComposerToolbar
                archive={offersArchive}
                className={moreBelowShadow(moreBelow)}
              />
            ) : (
              <div
                data-note-toolbar=""
                // "Close" follows the text for the keyboard, and stands last (Keep).
                className={`relative flex flex-row-reverse flex-wrap-reverse items-center ${tightToolbar ? '' : 'my-1'} ${moreBelowShadow(moreBelow)}`}
              >
                <button
                  type="button"
                  onClick={() => leaveComposer()}
                  className={`${textButtonClass} mr-[15px]`}
                >
                  {t('common:close')}
                </button>
                {formatting.open &&
                  editor &&
                  (mode === 'list' && (formatting.target !== 'body' || !mixed) ? (
                    <ItemFormatBar
                      state={itemFormat}
                      onFormat={(command) => checklistRef.current?.format(command)}
                      className="left-2"
                    />
                  ) : (
                    <FormatBar editor={editor} className="left-2" />
                  ))}
                <div ref={toolbarRef} className="flex flex-auto flex-wrap items-center">
                  {/* Keep formats list items too (COMP-02/03). */}
                  <FormatOptionsButton formatting={formatting} gap={toolbarGapClass} />
                  <PalettePopover
                    color={color}
                    background={background}
                    onColor={setColor}
                    onBackground={setBackground}
                    triggerClassName={`${cardButtonClass} ${toolbarGapClass}`}
                    triggerStyle={{ width: 34, height: 34 }}
                    inComposer
                  />
                  <ReminderButton
                    className={`${cardButtonClass} ${toolbarGapClass}`}
                    picker={(close) => (
                      <ReminderPicker reminder={reminder} onApply={setReminder} onDone={close} />
                    )}
                  />
                  <CollaboratorButton
                    ref={shareButtonRef}
                    gap={toolbarGapClass}
                    onOpen={openShare}
                  />
                  <IconButton
                    svg={imageSvg}
                    label={t('addImage')}
                    size={34}
                    iconSize={18}
                    bare
                    className={`${cardButtonClass} ${toolbarGapClass}`}
                    onClick={() => imageInputRef.current?.click()}
                  />
                  <PictureInput inputRef={imageInputRef} onPick={addImages} />
                  {offersArchive && (
                    <IconButton
                      svg={archiveSvg}
                      label={t('notes:archiveNote')}
                      size={34}
                      iconSize={18}
                      bare
                      className={`${cardButtonClass} ${toolbarGapClass}`}
                      onClick={() => void save({ archive: true })}
                    />
                  )}
                  <Menu.Root modal={false}>
                    <Menu.Trigger
                      ref={moreRef}
                      aria-label={t('more')}
                      data-tooltip={t('more')}
                      className={`${cardButtonClass} ${toolbarGapClass}`}
                      style={{ width: 34, height: 34 }}
                    >
                      <Icon svg={moreSvg} size={18} />
                    </Menu.Trigger>
                    <Menu.Portal>
                      <MenuUnderButton button={moreRef}>
                        <Menu.Popup data-composer-popover className={keepMenuPopupClass}>
                          <Menu.Item
                            className={keepMenuItemClass}
                            onClick={() => setLabelPicker(true)}
                          >
                            {labelIds.length > 0 ? t('labels:changeLabels') : t('labels:addLabel')}
                          </Menu.Item>
                          <Menu.Item className={keepMenuItemClass} onClick={addDrawing}>
                            {t('editor:addDrawing')}
                          </Menu.Item>
                          {holdsNote && (
                            <Menu.Item className={keepMenuItemClass} onClick={copyDraft}>
                              {t('makeACopy')}
                            </Menu.Item>
                          )}
                          <Menu.Item
                            className={keepMenuItemClass}
                            onClick={() => toggleCheckboxes()}
                          >
                            {mode === 'list'
                              ? t('editor:hideCheckboxes')
                              : t('editor:showCheckboxes')}
                          </Menu.Item>
                          {holdsNote && google.available && (
                            <Menu.Item className={keepMenuItemClass} onClick={sendToGoogleDocs}>
                              {t('editor:copyToGoogleDocs')}
                            </Menu.Item>
                          )}
                          <Menu.Item
                            disabled={!holdsNote || !online}
                            className={`${keepMenuItemClass} ${keepMenuDisabledClass}`}
                            onClick={() => void showDraftHistory()}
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
                          {holdsNote && (
                            <Menu.Item
                              className={`${keepMenuItemClass} relative mt-1 before:absolute before:-top-0.5 before:right-3 before:left-3 before:h-px before:bg-(--outline-variant)`}
                              onClick={() => void save({ trash: true })}
                            >
                              {t('deleteNote')}
                            </Menu.Item>
                          )}
                        </Menu.Popup>
                      </MenuUnderButton>
                    </Menu.Portal>
                  </Menu.Root>
                  <IconButton
                    svg={undoSvg}
                    label={t('editor:undo')}
                    size={34}
                    iconSize={18}
                    bare
                    className={`${cardButtonClass} ${toolbarGapClass}`}
                    disabled={!canUndo}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => runHistory('undo')}
                  />
                  <IconButton
                    svg={redoSvg}
                    label={t('editor:redo')}
                    size={34}
                    iconSize={18}
                    bare
                    className={`${cardButtonClass} ${toolbarGapClass}`}
                    disabled={!canRedo}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => runHistory('redo')}
                  />
                </div>
              </div>
            )}
            {tips.tip && <TipBand key={tips.tip} tip={tips.tip} onGone={tips.lower} />}

            {extras && (
              <ShareDialog
                open={showShare}
                onOpenChange={setShowShare}
                collaborators={draftCollaborators}
                isOwner
                mayShare
                onInvite={(added, role) => setInvites(withPeople({ added, removed: [] }, role))}
                onRole={(userId, role) =>
                  setInvites((prev) =>
                    prev.map((i) => (invitedId(i.email) === userId ? { ...i, role } : i)),
                  )
                }
                onRemove={(userId) => setInvites(withPeople({ added: [], removed: [userId] }))}
              />
            )}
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
                  <PanelUnderButton button={moreRef} kind="menu">
                    <Popover.Popup
                      data-composer-popover
                      aria-label={t('editor:linkNote')}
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
                  </PanelUnderButton>
                </Popover.Portal>
              </Popover.Root>
            )}
            {!offlineLocked && (
              <CaretHelp
                editor={showBody ? editor : null}
                list={checklistRef}
                links={links}
                canEdit
                onLabel={putLabel}
                onCreateLabel={createLabel}
                announce={announce}
              />
            )}
            {labelPicker && (
              <Popover.Root
                open
                onOpenChange={(o, details) => {
                  if (o) return;
                  setLabelPicker(false);
                  returnCaretOnCancel(editor, details.reason);
                }}
              >
                <Popover.Trigger
                  className="absolute bottom-12 left-4 h-px w-px opacity-0"
                  aria-hidden
                  tabIndex={-1}
                />
                <Popover.Portal>
                  <PanelUnderButton button={moreRef} kind="menu">
                    <Popover.Popup
                      data-composer-popover
                      aria-label={t('labels:labelNote')}
                      className={labelPickerPopupClass}
                    >
                      <LabelPicker
                        selectedIds={labelIds}
                        onToggle={putLabel}
                        onCreate={createLabel}
                        onAdded={() => tips.raise('quick-labels')}
                      />
                    </Popover.Popup>
                  </PanelUnderButton>
                </Popover.Portal>
              </Popover.Root>
            )}
          </div>
        )}
        {onPeople && (
          <KeepShareBox
            ref={shareBoxRef}
            collaborators={draftCollaborators}
            mayShare
            onSave={(changes) => {
              setInvites(withPeople(changes));
              closeShare();
            }}
            onCancel={closeShare}
            onLeave={() => leaveComposer()}
          />
        )}
      </div>
      <TemplatePickerDialog open={showTemplates} onOpenChange={setShowTemplates} />
      {historyOf && (
        <VersionHistoryDialog
          note={historyOf}
          open
          onOpenChange={(open) => {
            if (open) return;
            setHistoryOf(null);
            void openAsNote(historyOf.id);
          }}
        />
      )}
    </div>
  );
}

/**
 * The open composer's toolbar while Keep is offline (MATRIX OFF-04): the
 * buttons it had, dimmed and inert, the picture one renamed; no formatting,
 * undo, redo or Close.
 */
function OfflineComposerToolbar({ archive, className }: { archive: boolean; className: string }) {
  const { t } = useTranslation('notes');
  return (
    <div className={`my-1 flex flex-wrap items-center ${className}`}>
      <LockedPaletteButton className={toolbarGapClass} />
      <LockedIconButton
        svg={addAlertSvg}
        label={t('reminders:addReminder')}
        className={toolbarGapClass}
      />
      <LockedIconButton
        svg={personAddSvg}
        label={t('sharing:collaborator')}
        className={toolbarGapClass}
      />
      <LockedIconButton
        svg={imageSvg}
        label={t('imageUploadsUnavailable')}
        className={toolbarGapClass}
      />
      {archive && (
        <LockedIconButton svg={archiveSvg} label={t('archiveNote')} className={toolbarGapClass} />
      )}
      <LockedIconButton svg={moreSvg} label={t('more')} className={toolbarGapClass} />
    </div>
  );
}

/** The draft reminder picker inside an uncontrolled popover. */
