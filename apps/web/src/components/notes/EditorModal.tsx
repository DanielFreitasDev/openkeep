import { Dialog } from '@base-ui/react/dialog';
import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import addBoxSvg from '@material-symbols/svg-700/outlined/add_box.svg?raw';
import arrowBackSvg from '@material-symbols/svg-700/outlined/arrow_back.svg?raw';
import attachFileSvg from '@material-symbols/svg-700/outlined/attach_file.svg?raw';
import brushSvg from '@material-symbols/svg-700/outlined/brush.svg?raw';
import checkboxSvg from '@material-symbols/svg-700/outlined/check_box.svg?raw';
import checkboxBlankSvg from '@material-symbols/svg-700/outlined/check_box_outline_blank.svg?raw';
import contentCopySvg from '@material-symbols/svg-700/outlined/content_copy.svg?raw';
import deleteSvg from '@material-symbols/svg-700/outlined/delete.svg?raw';
import deleteSweepSvg from '@material-symbols/svg-700/outlined/delete_sweep.svg?raw';
import documentScannerSvg from '@material-symbols/svg-700/outlined/document_scanner.svg?raw';
import downloadSvg from '@material-symbols/svg-700/outlined/download.svg?raw';
import historySvg from '@material-symbols/svg-700/outlined/history.svg?raw';
import labelSvg from '@material-symbols/svg-700/outlined/label.svg?raw';
import lockSvg from '@material-symbols/svg-700/outlined/lock.svg?raw';
import lockOpenSvg from '@material-symbols/svg-700/outlined/lock_open.svg?raw';
import micSvg from '@material-symbols/svg-700/outlined/mic.svg?raw';
import noteStackSvg from '@material-symbols/svg-700/outlined/note_stack.svg?raw';
import photoCameraSvg from '@material-symbols/svg-700/outlined/photo_camera.svg?raw';
import printSvg from '@material-symbols/svg-700/outlined/print.svg?raw';
import searchSvg from '@material-symbols/svg-700/outlined/search.svg?raw';
import shareSvg from '@material-symbols/svg-700/outlined/share.svg?raw';
import {
  type AiNoteAction,
  comparePositions,
  FILE_ACCEPT,
  type FullNote,
  htmlToPlainText,
  isMixedNote,
  LIMITS,
  parseNoteLinkHref,
} from '@openkeep/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import addAlertSvg from '../../assets/icons/add-alert.svg?raw';
import archiveSvg from '../../assets/icons/archive.svg?raw';
import autoAwesomeSvg from '../../assets/icons/auto-awesome.svg?raw';
import deleteForeverSvg from '../../assets/icons/delete-forever.svg?raw';
import imageSvg from '../../assets/icons/image.svg?raw';
import moreSvg from '../../assets/icons/more-vert.svg?raw';
import paletteSvg from '../../assets/icons/palette.svg?raw';
import personAddSvg from '../../assets/icons/person-add.svg?raw';
import redoSvg from '../../assets/icons/redo.svg?raw';
import restoreSvg from '../../assets/icons/restore-from-trash.svg?raw';
import formatSvg from '../../assets/icons/text-format.svg?raw';
import undoSvg from '../../assets/icons/undo.svg?raw';
import { useAi } from '../../hooks/use-ai.js';
import { useAttachmentMutations } from '../../hooks/use-attachment-mutations.js';
import { audioRecordingSupported, useAudioRecorder } from '../../hooks/use-audio-recorder.js';
import { useAutosave } from '../../hooks/use-autosave.js';
import { useBoardActions } from '../../hooks/use-board-actions.js';
import { useCardLinks } from '../../hooks/use-card-links.js';
import { useNoteFromTemplate } from '../../hooks/use-create-note.js';
import { useExtras } from '../../hooks/use-extras.js';
import { useFieldHistory } from '../../hooks/use-field-history.js';
import { useFileDrop } from '../../hooks/use-file-drop.js';
import { useFormatting } from '../../hooks/use-formatting.js';
import { useCopyToGoogleDocs, useGoogleIntegration } from '../../hooks/use-google.js';
import { useHideCheckboxes } from '../../hooks/use-hide-checkboxes.js';
import { useKeyScope } from '../../hooks/use-key-scope.js';
import { useNoteLabels } from '../../hooks/use-label-mutations.js';
import { useKeepCompact } from '../../hooks/use-layout.js';
import { type LimitNotices, useLimitNotices } from '../../hooks/use-limit-notices.js';
import { useNoteLinkPreviews } from '../../hooks/use-link-previews.js';
import { useNoteMutations } from '../../hooks/use-note-mutations.js';
import { useNotePeople } from '../../hooks/use-note-people.js';
import { useCorpusNote } from '../../hooks/use-notes-corpus.js';
import { useOfflineLocked } from '../../hooks/use-online.js';
import { usePrintNote } from '../../hooks/use-print-note.js';
import { useProtectionMutations, useRevealed } from '../../hooks/use-protection.js';
import { useSearchedThing } from '../../hooks/use-searched-thing.js';
import { useSharingOff } from '../../hooks/use-sharing-off.js';
import { type BandTipId, useTipBand } from '../../hooks/use-tip.js';
import { ApiError } from '../../lib/api.js';
import { grabImageTextApi } from '../../lib/attachments-api.js';
import { countBody, countedText, isNearBodyLimit } from '../../lib/body-count.js';
import { setBodyLinks } from '../../lib/body-links.js';
import { bodyReads, focusBody, mergeBody, newBody, putBody } from '../../lib/body-state.js';
import { formatCreatedTooltip, formatEdited } from '../../lib/dates.js';
import { downloadNoteMarkdown } from '../../lib/download-markdown.js';
import { newPageAddress, showsDrawing } from '../../lib/drawing-pages.js';
import { opensOnPeople, takeEditorOrigin } from '../../lib/editor-origin.js';
import { converts, type FieldSnapshot, type HistoryItem } from '../../lib/field-history.js';
import { applyFind, currentMatch, findInText, findMatchCount } from '../../lib/find-in-note.js';
import { currentNoteId } from '../../lib/keep-history.js';
import { isKeepCompact, isPhoneLayout } from '../../lib/layout.js';
import { moreBelowShadow, watchMoreBelow } from '../../lib/more-below.js';
import { noteKey } from '../../lib/note-keys.js';
import {
  type ConvertVars,
  contentUnderWay,
  convertRefusal,
  noteMutationKeys,
  writeNote,
} from '../../lib/note-mutation-defaults.js';
import { canEditContent, isViewer } from '../../lib/note-permissions.js';
import { noteWritesSettled } from '../../lib/note-queue.js';
import {
  isEmptyNote,
  isLinksOnly,
  isPictureOnly,
  selectImageStack,
} from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { pastedPictures } from '../../lib/pictures.js';
import { metaQuery, settingsQuery } from '../../lib/queries.js';
import { scrollbarGutter } from '../../lib/scrollbar.js';
import { switchView } from '../../lib/switch-view.js';
import {
  chainFromCaret,
  NOTE_INPUT_RULES,
  noteExtensions,
  returnCaretOnCancel,
} from '../../lib/tiptap.js';
import { takeForNote } from '../../stores/announcer.js';
import { clearBoardHistory } from '../../stores/board-history.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { useUiStore } from '../../stores/ui.js';
import { BottomSheet, SheetItem } from '../BottomSheet.js';
import { Icon } from '../Icon.js';
import { cardButtonClass, IconButton, LockedIconButton, toolbarGapClass } from '../IconButton.js';
import { NoteLabelChips } from '../labels/LabelChips.js';
import { labelPickerPopupClass, NoteLabelPicker } from '../labels/LabelPicker.js';
import { LabelSuggestions } from '../labels/LabelSuggestions.js';
import { keepMenuItemClass, keepMenuLastItemClass, keepMenuPopupClass } from '../menu-styles.js';
import { textButtonClass } from '../text-button.js';
import { MenuUnderButton, PanelUnderButton } from '../UnderButton.js';
import { AiReviewDialog } from './AiReviewDialog.js';
import { AudioRecorderBar } from './AudioRecorderBar.js';
import { CaretHelp } from './CaretHelp.js';
import type { ChecklistHandle, ItemFormatState } from './ChecklistEditor.js';
import { ChecklistEditor } from './ChecklistEditor.js';
import { ChipRow } from './ChipRow.js';
import { CollaboratorButton } from './CollaboratorButton.js';
import { ColorPicker } from './ColorPicker.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { byPosition, displayGroups, indentTipDue } from './checklist-logic.js';
import { DeleteNotesDialog } from './DeleteNotesDialog.js';
import { DropCover } from './DropCover.js';
import { FindBar } from './FindBar.js';
import { FormatBar, FormatOptionsButton, ItemFormatBar } from './FormatBar.js';
import { NoteShareBox, type ShareBoxHandle } from './KeepShareBox.js';
import { OpenLinkPreviews } from './LinkPreviews.js';
import { NoteBackgroundArt } from './NoteBackground.js';
import { NoteBacklinks } from './NoteBacklinks.js';
import { NoteFileChips } from './NoteFileChips.js';
import { NoteImages } from './NoteImages.js';
import { NotePicker, pickNoteLink } from './NotePicker.js';
import { LockedPaletteButton, PalettePopover } from './PalettePopover.js';
import { PeopleDiscs } from './PeopleDiscs.js';
import { PictureInput } from './PictureInput.js';
import { pinGlyph } from './pin-glyph.js';
import { Recordings } from './Recordings.js';
import { ReminderButton } from './ReminderButton.js';
import { NoteReminderChip } from './ReminderChip.js';
import { NoteReminderPicker } from './ReminderPicker.js';
import { SentBand } from './SentBand.js';
import { NoteShareDialog } from './ShareDialog.js';
import { isPendingShare } from './SharedFromBand.js';
import { TipBand } from './TipBand.js';
import { TitleField, type TitleHandle } from './TitleField.js';
import { VersionHistoryDialog } from './VersionHistoryDialog.js';

/** Stands in for "there is no committed value to compare against". */
const UNTRACKED = Symbol('untracked');

/** What goes with showing or hiding the checkboxes here, once it is on screen. */
interface Conversion {
  /** The note as it was, for Undo to give back; null when this is the Undo. */
  before: FieldSnapshot | null;
  /** The caret goes to the end of what the note has become. */
  caret: boolean;
  /** By the shortcut, which says one thing more than the menu (Keep). */
  byKey: boolean;
  /** The shortcut once more, before this was on screen. */
  again: boolean;
  /** The completed items go, rather than become lines. */
  deleteChecked?: boolean;
}

type MobileSheet = 'add' | 'palette' | 'more' | 'reminder' | 'labels' | null;

/** What Keep leaves of the window above and below its tallest open note. */
const EDITOR_MARGIN = 90;

/**
 * Keep sets the floating editor 27.5% of the way down the height it leaves
 * free (its 16px frame included; below 600px the dialog runs edge to edge and
 * the frame goes) and eases it there when the note grows or shrinks. One that
 * fills the height it may take starts 30px down, frame aside (MATRIX OPEN-01).
 * The phone layer uses the full-screen sheet instead.
 */
function placeEditorDialog(node: HTMLElement) {
  if (isPhoneLayout()) {
    node.style.top = '';
    return;
  }
  const frame = isKeepCompact() ? 0 : 16;
  const free = window.innerHeight - node.offsetHeight - 2 * frame;
  const full = free - 2 * frame <= EDITOR_MARGIN;
  setSheetTop(node, (full ? 30 : free * 0.275) + frame);
}

/**
 * Never so low that the sheet's foot would leave a window it fits in.
 * `--sheet-top` tells the Collaborators box how much room there is under it.
 */
function setSheetTop(node: HTMLElement, wanted: number) {
  const top = Math.min(wanted, Math.max(0, window.innerHeight - node.offsetHeight));
  node.style.top = `${top}px`;
  node.style.setProperty('--sheet-top', `${top}px`);
}

/** A note opened on its people starts 27.5% of the way down the whole window (Keep). */
function placeOnPeople(node: HTMLElement) {
  setSheetTop(node, window.innerHeight * 0.275 + (isKeepCompact() ? 0 : 16));
}

/**
 * Which container transform the modal opens with, or null when motion is off.
 * Desktop morphs the card into the floating dialog; mobile morphs it into the
 * whole screen, the way the Keep app expands a note.
 */
function morphKind(): 'desktop' | 'mobile' | null {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  return isPhoneLayout() ? 'mobile' : 'desktop';
}

/**
 * Keep's desktop morph fades the note's content in (or out) over the 218ms the
 * sheet takes to grow (or shrink), ease-in, while the sheet itself — its
 * colour, border and shadow on the popup — stays drawn.
 */
function fadeContent(popup: HTMLElement, direction: 'in' | 'out') {
  const frames =
    direction === 'in' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }];
  for (const child of Array.from(popup.children)) {
    child.animate(frames, {
      duration: 218,
      easing: 'ease-in',
      fill: direction === 'out' ? 'forwards' : 'none',
    });
  }
}

function htmlIsBlank(html: string): boolean {
  // A divider carries no text but is still something the user put there.
  if (/<hr\s*\/?>/i.test(html)) return false;
  return (
    html
      .replace(/<[^>]+>/g, '')
      .replaceAll('&nbsp;', ' ')
      .trim() === ''
  );
}

/** Body html → plain text for the Web Share sheet (server-sanitized input). */
function htmlToShareText(html: string): string {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div.innerText;
}

/**
 * Word/character count for the body. The body cap (20,000 characters) used to
 * be invisible until a save bounced off it, so the character half switches to
 * "used / max" once the note is within 10% of the ceiling.
 */
function BodyCounts({ words, chars, lang }: { words: number; chars: number; lang: string }) {
  const { t } = useTranslation('editor');
  const max = LIMITS.noteBodyTextMax;
  const nearLimit = isNearBodyLimit(chars);
  return (
    <span
      className={`text-xs ${nearLimit ? 'text-red-600 dark:text-red-400' : 'text-on-surface-variant'}`}
    >
      {t('wordCount', { count: words })}
      {' · '}
      {nearLimit
        ? t('charCountLimit', { used: chars.toLocaleString(lang), max: max.toLocaleString(lang) })
        : t('charCount', { count: chars })}
    </span>
  );
}

/** Keep-app editor chrome buttons: top-bar rounded squares, bottom-bar circles. */
function MobileAction({
  svg,
  label,
  active,
  round,
  onClick,
}: {
  svg: string;
  label: string;
  active?: boolean;
  round?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`flex h-11 w-11 flex-none items-center justify-center text-on-surface focus-visible:outline-2 focus-visible:outline-(--primary) ${
        round ? 'rounded-full' : 'rounded-xl'
      } ${active ? 'bg-accent-container' : 'bg-(--surface-hover)'}`}
    >
      <Icon svg={svg} size={20} />
    </button>
  );
}

/** Route-driven editor: open when ?note=<id> is present on any shell route. */
export function EditorModal() {
  const search = useSearch({ strict: false }) as {
    note?: string;
    new?: boolean;
    drawing?: string;
    viewer?: string;
    record?: boolean;
  };
  const navigate = useNavigate();
  const noteId = search.note;

  const close = () => {
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, note: undefined, new: undefined }),
      resetScroll: false,
    });
  };

  // The drawing editor covers the whole window, so the note editor stands
  // down while it is up. A picture opened on its own leaves the note painted
  // under its veil, as on Keep, but out of reach (see `covered`).
  if (!noteId || showsDrawing(search)) return null;
  return (
    <EditorDialog
      key={noteId}
      noteId={noteId}
      isNew={search.new === true}
      autoRecord={search.record === true}
      covered={Boolean(search.viewer)}
      onClose={close}
    />
  );
}

function EditorDialog({
  noteId,
  isNew,
  autoRecord,
  covered,
  onClose,
}: {
  noteId: string;
  isNew: boolean;
  autoRecord: boolean;
  covered: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('editor');
  const m = useNoteMutations();
  const { note, gone } = useCorpusNote(noteId);

  /**
   * The board's undo starts over as a note opens and as it closes, and closing
   * takes the snackbar down (Keep). That comes before whatever is done to the
   * note on its way out, which has a snackbar and an undo of its own.
   */
  const left = useRef(false);
  const show = useSnackbarStore((s) => s.show);
  const leave = useCallback(() => {
    if (left.current) return;
    left.current = true;
    clearBoardHistory();
    useSnackbarStore.getState().clearPassing();
  }, []);
  const close = useCallback(() => {
    leave();
    onClose();
  }, [leave, onClose]);
  useEffect(() => {
    clearBoardHistory();
    // Back, or a link to another note, takes it away without closing it.
    return () => {
      if (currentNoteId() !== noteId) leave();
    };
  }, [noteId, leave]);

  // A note that was open and is gone (deleted elsewhere, access withdrawn)
  // closes, once the server has said so: the device's copy the board boots
  // from can predate a note made elsewhere. A deep link to a note that never
  // existed, or that is not this account's, renders no editor and just shows
  // the board, leaving the address as typed, as Keep does.
  // Keep says so when it was somebody else's.
  const hadNote = useRef<FullNote>(undefined);
  if (note) hadNote.current = note;
  useEffect(() => {
    if (!gone || !hadNote.current || left.current) return;
    close();
    if (hadNote.current.role !== 'owner') show({ message: t('notes:noteUnshared') });
  }, [gone, close, show, t]);

  // A protected note arrives with nothing in it, so there is no editor to
  // open: the URL bounces to the unlock prompt, which navigates back here
  // once the curtain is up. Closing the prompt leaves the board, not a shell.
  const revealed = useRevealed();
  const hidden = note?.locked === true && !revealed;
  const setUnlockPrompt = useUiStore((s) => s.setUnlockPrompt);
  useEffect(() => {
    if (!hidden) return;
    setUnlockPrompt(noteId);
    close();
  }, [hidden, noteId, setUnlockPrompt, close]);

  // A note just shared with me opens only through Keep's safety question
  // (SHARE-02), whichever road led here: the card or a `#NOTE/<id>` link.
  const pendingShare = note !== undefined && isPendingShare(note);
  const setPendingSharePrompt = useUiStore((s) => s.setPendingSharePrompt);
  useEffect(() => {
    if (!pendingShare) return;
    setPendingSharePrompt(noteId);
    close();
  }, [pendingShare, noteId, setPendingSharePrompt, close]);

  if (!note || hidden || pendingShare) return null;
  return (
    <EditorBody
      note={note}
      isNew={isNew}
      autoRecord={autoRecord}
      covered={covered}
      onLeave={leave}
      onClose={close}
      t={t}
      lang={i18n.language}
      m={m}
    />
  );
}

function EditorBody({
  note,
  isNew,
  autoRecord,
  covered,
  onLeave,
  onClose,
  t,
  lang,
  m,
}: {
  note: FullNote;
  isNew: boolean;
  autoRecord: boolean;
  /**
   * A picture of the note is open in the viewer, over this editor: the editor
   * stays painted under the veil, as Keep's does, but inert — no focus, no
   * pointer, no dismissal — until the viewer hands it back.
   */
  covered: boolean;
  /** It is about to close: ahead of anything its closing has to say. */
  onLeave: () => void;
  onClose: () => void;
  t: (k: string, o?: Record<string, unknown>) => string;
  lang: string;
  m: ReturnType<typeof useNoteMutations>;
}) {
  const trashed = note.trashedAt !== null;
  // Two different read-onlys: the trash freezes the whole note for everyone,
  // view-only freezes just the shared content — this person keeps their own
  // pin, color, labels and reminder, so the chrome around it stays live.
  const viewOnly = isViewer(note);
  const isMine = note.role === 'owner';
  /**
   * Keep's offline editor (MATRIX OFF-08): the title, the text and the items
   * take no input, the toolbar dims to 25% and does nothing, and formatting,
   * undo, redo and "+ List item" go away; "Edited" and Close stay. What was
   * typed before the connection dropped is already queued and syncs later.
   * With the OpenKeep extras on, the note stays editable offline.
   */
  const offlineLocked = useOfflineLocked();
  const canEditOnline = canEditContent(note);
  const canEdit = canEditOnline && !offlineLocked;
  const board = useBoardActions();
  const extras = useExtras();
  const google = useGoogleIntegration();
  const copyToGoogleDocs = useCopyToGoogleDocs();
  const thing = useSearchedThing();
  const ai = useAi();
  const compact = useKeepCompact();
  // The buttons the extras add leave "Close" no room at Keep's 50px a button.
  const barGap = extras ? 'mx-[3px]' : toolbarGapClass;
  const isList = note.type === 'list';
  /**
   * A list can carry text above its checklist — a mixed note (R13, an OpenKeep
   * extra, DECISIONS #72). One that has text always shows it, extras or not,
   * so nothing a note holds is ever hidden; "Add text" opens the field on a
   * list that has none yet.
   */
  const mixedNow = isMixedNote(note);
  // Sticky for the session: emptying the text while typing must not take the
  // field away under the caret. A conversion starts over (before it is painted:
  // "Add checkboxes" must not blink the text away).
  const [listBodyOpen, setListBodyOpen] = useState(mixedNow);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the type is the trigger — a conversion decides afresh
  useLayoutEffect(() => setListBodyOpen(isMixedNote(note)), [note.type]);
  useLayoutEffect(() => {
    if (mixedNow) setListBodyOpen(true);
  }, [mixedNow]);
  const listBody = isList && listBodyOpen;
  /** Whether the TipTap body is part of the note on screen. */
  const showBody = !isList || listBody;
  const [itemFormat, setItemFormat] = useState<ItemFormatState | null>(null);
  const navigate = useNavigate();
  const noteFromTemplate = useNoteFromTemplate();
  // Block grid/base single-char shortcuts while the editor is open; Ctrl+F is
  // the one key the editor claims for itself (assigned below, through a ref, so
  // the binding registered here stays stable for the editor's whole life).
  const openFindRef = useRef<() => void>(() => {});
  const checklistRef = useRef<ChecklistHandle | null>(null);
  /** The keys that act on the whole note, on the board and in an open one alike (Keep). */
  const noteKeysRef = useRef({ archive: () => {}, pin: () => {}, remove: () => {} });
  // Keep's list-item keys. They reach the engine only when the focus is not
  // typing — inside the title, the body or an item's text field `n` is still the
  // letter n — so the checklist's own "selected item" is what they steer. On a
  // note that is not a list there is no handle to ask, and they do nothing.
  const editorBindings = useMemo(
    () => ({
      e: () => noteKeysRef.current.archive(),
      f: () => noteKeysRef.current.pin(),
      '#': () => noteKeysRef.current.remove(),
      delete: () => noteKeysRef.current.remove(),
      // Find in the note is an OpenKeep extra; without it Ctrl+F stays the
      // browser's, as in Keep.
      // The non-typing item selection (n/p, Shift+N/P) is an extra as well;
      // Keep's own list keys are Ctrl+O/P, handled in the items.
      ...(extras
        ? {
            'mod+f': () => openFindRef.current(),
            n: () => checklistRef.current?.selectItem(1),
            p: () => checklistRef.current?.selectItem(-1),
            'shift+n': () => checklistRef.current?.moveItem(1),
            'shift+p': () => checklistRef.current?.moveItem(-1),
          }
        : {}),
    }),
    [extras],
  );
  useKeyScope('editor', editorBindings);

  // Keep's "Add drawing": the full-screen drawing editor takes over; back
  // returns here with the drawing stacked above the title.
  const addDrawing = () => {
    saveTyping();
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, ...newPageAddress() }),
      resetScroll: false,
    });
  };
  /**
   * Following a note link, in either direction: the body's `[[` links and the
   * backlink chips. The editor is route-driven, so "open the other note" is
   * the same URL change a deep link makes — the modal is keyed by the id and
   * simply becomes that note, with the back button undoing the hop.
   */
  const openNote = (id: string) => {
    saveTyping();
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, note: id, new: undefined }),
      resetScroll: false,
    });
  };

  /**
   * A click on a link to another note stays inside the app, for who may only
   * read this one: its links are live (`CaretHelp` opens the writer's).
   */
  const interceptNoteLink = (e: MouseEvent) => {
    const href = (e.target as HTMLElement).closest?.('a[href]')?.getAttribute('href');
    const id = href ? parseNoteLinkHref(href) : null;
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    openNote(id);
  };

  const { data: settings } = useQuery(settingsQuery);
  const queryClient = useQueryClient();
  const show = useSnackbarStore((s) => s.show);
  /** What the note's own words link to: an address, or a label of it typed as `#label`. */
  const links = useCardLinks(note);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  /** The AI action under review (summary or title), while its dialog is open. */
  const [aiAction, setAiAction] = useState<AiNoteAction | null>(null);
  const [labelPicker, setLabelPicker] = useState(false);
  const { put: putLabel, create: createLabel } = useNoteLabels(note.id);
  const tips = useTipBand();
  const tipAboutHash = () => tips.raise('quick-labels');
  const [notePicker, setNotePicker] = useState(false);
  /** From the card's Collaborator button, Keep opens the note on its people. */
  const [showShare, setShowShare] = useState(() => opensOnPeople(note.id));
  const sharing = useSharingOff();
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  // Keep shows a note's people on the note's own sheet; the extras, in a
  // dialog over it.
  const onPeople = showShare && !extras;
  const popupRef = useRef<HTMLDivElement | null>(null);
  const formatting = useFormatting(popupRef, isList ? 'items' : 'body', canEdit && !onPeople);
  /** Keep formats list items too; in a mixed note, whichever half has the caret. */
  const formatItems = isList && (formatting.target !== 'body' || !listBody);
  const shareBoxRef = useRef<ShareBoxHandle | null>(null);
  const shareButtonRef = useRef<HTMLButtonElement | null>(null);
  const [sheet, setSheet] = useState<MobileSheet>(null);
  const titleRef = useRef<TitleHandle | null>(null);
  /** Which of the two histories the toolbar buttons should reach for first. */
  const lastSurfaceRef = useRef<'body' | 'fields'>('fields');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const closingRef = useRef(false);
  const attachmentM = useAttachmentMutations();
  // Keep's voice note. Offered only where the browser can actually run it
  // (MediaRecorder + a secure context) and never on a note this person may
  // only read — the take lands as an attachment, which is shared content.
  const canRecord = canEdit && audioRecordingSupported();
  // A take counts as content the moment it exists, not when its upload acks:
  // the untouched-note discard below reads the note's own attachments, which
  // stay empty until then — and a note created by the FAB to record into is
  // exactly the note that discard is aimed at.
  const recordedRef = useRef(false);
  const recorder = useAudioRecorder(
    (file) => {
      recordedRef.current = true;
      attachmentM.uploadAudio.mutate({ noteId: note.id, file });
    },
    (kind) =>
      show({
        message: t(
          kind === 'denied'
            ? 'micDenied'
            : kind === 'tooShort'
              ? 'recordingTooShort'
              : 'recordingFailed',
        ),
      }),
  );
  const recordingRef = useRef(false);
  recordingRef.current = recorder.status !== 'idle';

  // Arrived from the FAB's "Recording": arm the mic once, then drop the flag
  // from the URL so a reload (or the back button) does not record again.
  const autoRecordedRef = useRef(false);
  useEffect(() => {
    if (!autoRecord || autoRecordedRef.current) return;
    autoRecordedRef.current = true;
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, record: undefined }),
      replace: true,
      resetScroll: false,
    });
    if (canRecord) void recorder.start();
  }, [autoRecord, canRecord, recorder.start, navigate]);

  const printNote = usePrintNote();
  const protection = useProtectionMutations();
  const setOpenEditorNoteId = useUiStore((s) => s.setOpenEditorNoteId);

  /**
   * Protecting the note one is reading closes it — otherwise the only sign
   * anything happened is a snackbar, and the point of the lock is the card it
   * leaves on the board.
   */
  const toggleProtection = () => {
    saveTyping();
    if (note.locked) protection.unprotect.mutate(note.id);
    else {
      protection.protect.mutate(note.id);
      onClose();
    }
  };

  // The open note's card keeps its grid footprint with hidden content (Keep
  // web) — flagged before paint so the card never flashes under the morph.
  useLayoutEffect(() => {
    setOpenEditorNoteId(note.id);
    return () => setOpenEditorNoteId(null);
  }, [note.id, setOpenEditorNoteId]);

  /**
   * Opening the dialog moves the focus into the fields, and the browser
   * scrolls to whatever it focused — which on a note that leads with a tall
   * picture means opening half-way down it. Undo those first scrolls: the note
   * opens at the top of its first image, and the reader takes it from there.
   * Like the morph below, this runs from the ref callback, because Base UI
   * mounts the popup after the effects of the tree that renders it. The callback
   * has to stay the same one: React attaches a new one again, which would take
   * the reader back to the top at every render.
   */
  const [moreBelow, setMoreBelow] = useState(false);
  const attachScroll = useCallback((node: HTMLDivElement) => {
    scrollRef.current = node;
    const toTop = () => {
      node.scrollTop = 0;
    };
    toTop();
    node.addEventListener('focusin', toTop);
    window.setTimeout(() => node.removeEventListener('focusin', toTop), 250);
    const unwatch = watchMoreBelow(node, setMoreBelow);
    return () => {
      unwatch();
      scrollRef.current = null;
    };
  }, []);

  // Morph open from the clicked card's rect (desktop; deep links skip this).
  // Base UI mounts the popup a beat after the dialog tree, so the morph runs
  // from the popup's ref callback — the moment the node lands in the DOM.
  const morphedInRef = useRef(false);
  // Keep hides the page scrollbar while a note is open instead of reserving
  // its gutter the way Base UI's lock does (the dialog is `trap-focus`, so
  // Base UI's lock stays off and this one is the only writer).
  useLayoutEffect(() => {
    const body = document.body;
    const gutter = scrollbarGutter(window, document.documentElement, body);
    const previous = { overflow: body.style.overflow, marginRight: body.style.marginRight };
    body.style.overflow = 'hidden';
    // Keep pays the scrollbar's width back as a body margin, so the board
    // stays put while only the fixed header grows into the freed column.
    if (gutter > 0) body.style.marginRight = `${gutter}px`;
    return () => {
      body.style.overflow = previous.overflow;
      body.style.marginRight = previous.marginRight;
    };
  }, []);

  // Re-placed whenever the dialog's height changes (an image arriving, a line
  // typed). Wired from the ref callback: Base UI mounts the popup after this
  // component's effects have run, so an effect would find no node to watch.
  const placementRef = useRef<{ ro: ResizeObserver; onResize: () => void } | null>(null);
  /** The people take the place the note has, or had: only the window moves them. */
  const placeHeldRef = useRef(onPeople);
  useEffect(
    () => () => {
      const placement = placementRef.current;
      if (!placement) return;
      placement.ro.disconnect();
      window.removeEventListener('resize', placement.onResize);
    },
    [],
  );
  const watchPlacement = (node: HTMLElement) => {
    if (placementRef.current || typeof ResizeObserver === 'undefined') return;
    const onResize = () => placeEditorDialog(node);
    const ro = new ResizeObserver(() => {
      if (!placeHeldRef.current) placeEditorDialog(node);
    });
    ro.observe(node);
    window.addEventListener('resize', onResize);
    placementRef.current = { ro, onResize };
  };

  const attachPopup = (node: HTMLDivElement | null) => {
    popupRef.current = node;
    if (!node || morphedInRef.current) return;
    morphedInRef.current = true;
    if (onPeople) placeOnPeople(node);
    else placeEditorDialog(node);
    watchPlacement(node);
    const from = takeEditorOrigin(note.id);
    const kind = morphKind();
    if (!from || !kind) return;
    const to = node.getBoundingClientRect();
    if (to.width === 0 || to.height === 0) return;
    // Growing a card to full screen stretches its text on the way, so on
    // mobile the content fades in over the tail of the morph instead.
    if (kind === 'mobile') node.classList.add('editor-morph-in');
    // Keep grows a blank sheet out of the card and fades the note in on it
    // (218ms, ease-in, from the first frame), rather than scaling the text.
    // Its people grow along with the sheet.
    else if (!onPeople) fadeContent(node, 'in');
    node.animate(
      [
        {
          transformOrigin: '0 0',
          transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${
            from.width / to.width
          }, ${from.height / to.height})`,
        },
        { transformOrigin: '0 0', transform: 'none' },
      ],
      kind === 'mobile'
        ? { duration: 220, easing: 'cubic-bezier(0.05, 0.7, 0.1, 1)' }
        : { duration: 218, easing: 'cubic-bezier(0.25, 0.8, 0.25, 1)' },
    );
  };

  /** Morph back onto the card, then run the actual close. */
  const animateClose = (after: () => void) => {
    const popup = popupRef.current;
    const card = document.querySelector(`[data-note-id="${note.id}"]`);
    const from = card?.getBoundingClientRect();
    const kind = morphKind();
    if (!popup || !from || !kind) {
      after();
      return;
    }
    const to = popup.getBoundingClientRect();
    popup.style.pointerEvents = 'none';
    backdropRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 218,
      easing: 'ease-in',
      fill: 'forwards',
    });
    // Keep takes the people away at once, sheet and all, and fades the card in
    // as the veil goes.
    if (onPeople) {
      const step = { duration: 218, easing: 'ease-in', fill: 'forwards' } as const;
      card
        ?.querySelector('[data-editor-open]')
        ?.animate({ opacity: [0, 1], visibility: ['visible', 'visible'] }, step);
      const gone = popup.animate({ opacity: [0, 0] }, step);
      gone.finished.catch(() => undefined).finally(after);
      return;
    }
    // Mirror of the open morph: the content fades first, so the full-screen
    // surface shrinks back onto the card without squashing its text.
    if (kind === 'mobile') popup.classList.add('editor-morph-out');
    else fadeContent(popup, 'out');
    const anim = popup.animate(
      [
        { transformOrigin: '0 0', transform: 'none' },
        {
          transformOrigin: '0 0',
          transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${
            from.width / to.width
          }, ${from.height / to.height})`,
        },
      ],
      kind === 'mobile'
        ? { duration: 180, easing: 'cubic-bezier(0.3, 0, 0.8, 0.15)', fill: 'forwards' }
        : { duration: 218, easing: 'cubic-bezier(0.25, 0.8, 0.25, 1)', fill: 'forwards' },
    );
    anim.finished.catch(() => undefined).finally(after);
  };

  const noteIdRef = useRef(note.id);
  // Read through a ref: the guard has to compare against the note as it reads
  // now, not as it read when the autosave was created.
  const noteRef = useRef(note);
  noteRef.current = note;
  const autosave = useAutosave(
    (patch) => {
      m.patchContent.mutate({ id: noteIdRef.current, patch });
    },
    500,
    note.id,
    (field) => {
      if (field === 'title') return noteRef.current.title;
      if (field === 'bodyHtml') return noteRef.current.bodyHtml;
      // A field nobody tracks here must never compare equal to anything.
      return UNTRACKED;
    },
  );
  /** Sends what is still in its debounce, of the note and of its list, ahead of what comes next. */
  const saveTyping = () => {
    autosave.flush();
    checklistRef.current?.flush();
  };

  const bodyEmptyRef = useRef(htmlIsBlank(note.bodyHtml));
  /** Whether this session has typed into the body (merges respect the caret until then). */
  const bodyTouchedRef = useRef(false);
  /** Read by TipTap's callbacks, which outlive the render that created them. */
  const isListRef = useRef(isList);
  isListRef.current = isList;
  const showBodyRef = useRef(showBody);
  showBodyRef.current = showBody;
  const limitsRef = useRef<LimitNotices | null>(null);
  const typedInBodyRef = useRef(() => {});
  const editor = useEditor(
    {
      extensions: noteExtensions(t('notePlaceholder'), () => setNotePicker(true), {
        markdownPaste: extras,
        onFull: (full) => limitsRef.current?.text(full),
      }),
      content: note.bodyHtml,
      editable: canEdit,
      // The markdown extension owns pasted plain text end to end; StarterKit's
      // own paste rules are looser (they italicize `2 * 3 * 4`) and would fire
      // on the text this one deliberately leaves alone.
      enableInputRules: extras && NOTE_INPUT_RULES,
      enablePasteRules: false,
      onUpdate: ({ editor: ed, transaction }) => {
        // The line that makes room under a last table: nobody wrote it.
        if (!transaction.docChanged) return;
        // A checklist keeps its words in its items: the TipTap instance behind
        // it is empty and must never write the body, or opening a list could
        // save "<p></p>" over the text a later conversion back depends on.
        // A mixed note's body is on screen, and writes like a text note's.
        if (!showBodyRef.current) return;
        // Become a list a moment ago, and not on screen yet: same thing.
        const now = queryClient
          .getQueryData(notesQuery.queryKey)
          ?.find((n) => n.id === noteIdRef.current);
        if (now?.type === 'list' && !isListRef.current && !isMixedNote(now)) return;
        bodyTouchedRef.current = true;
        bodyEmptyRef.current = ed.isEmpty;
        lastSurfaceRef.current = 'body';
        if (!isHistoryTransaction(transaction)) typedInBodyRef.current();
        autosave.markDirty('bodyHtml', ed.getHTML());
      },
      // Leaving a field commits it: the debounce is there to batch keystrokes,
      // not to keep an edit the user has visibly walked away from in limbo.
      onBlur: () => autosave.flush(),
    },
    [extras],
  );

  // The permission can change under an open editor (the owner flips it from
  // another device), and `editable` was read when the instance was created.
  useEffect(() => {
    // No update event: flipping the mode changes no text, and an update here
    // would mark the body dirty and save it back unchanged (or, for a list,
    // empty).
    editor?.setEditable(canEdit, false);
  }, [editor, canEdit]);

  useEffect(() => {
    if (editor) setBodyLinks(editor, links);
  }, [editor, links]);

  // ------------------------------------------------------ session undo/redo
  /**
   * TipTap's history covers the body; the title (a native textarea) and the
   * list items (fields whose browser history is off) have nothing behind
   * Ctrl+Z. They get a ring buffer of snapshots
   * for the life of the editing session (see `lib/field-history.ts`) —
   * recorded as each edit lands, applied by writing the title back into its
   * uncontrolled textarea and handing the rows to the checklist. Showing or
   * hiding the checkboxes is a step among them, as in Keep.
   */
  const readFields = (): FieldSnapshot => ({
    title: titleRef.current?.value ?? note.title,
    items: isList
      ? (checklistRef.current?.snapshot() ??
        note.items.map(
          (i): HistoryItem => ({
            key: i.id,
            text: i.text,
            html: i.html,
            checked: i.checked,
            indent: i.indent,
            position: i.position,
          }),
        ))
      : null,
    body: showBody ? editor?.state : undefined,
  });
  const readFieldsRef = useRef(readFields);
  readFieldsRef.current = readFields;
  const history = useFieldHistory(() => readFieldsRef.current());
  typedInBodyRef.current = history.typedInBody;

  const applyFields = (snapshot: FieldSnapshot) => {
    if (titleRef.current?.value !== snapshot.title) {
      titleRef.current?.write(snapshot.title);
      // Undoing to the value the server already holds is not a save; the
      // autosave drops it, and the dirty flag it would have set with it.
      autosave.markDirty('title', snapshot.title);
    }
    const { items, body } = snapshot;
    if ((items !== null) === isList) {
      if (items) checklistRef.current?.restore(items);
      return;
    }
    // The checkboxes come, or go, again: with the note as it was, to the letter.
    if (editor && body) putBody(editor, body);
    convert(
      {
        to: items ? 'list' : 'text',
        back: {
          bodyHtml: editor && body && !editor.isEmpty ? editor.getHTML() : '',
          items: [...(items ?? [])]
            .sort(byPosition)
            .map(({ key, position: _position, ...item }) => ({ id: key, ...item })),
        },
      },
      { before: null, caret: true },
    );
  };

  /**
   * Ctrl+Z / Ctrl+Y across both histories. A keystroke belongs to the surface
   * it was typed in (inside the body, to ProseMirror's own keymap while its
   * history has a step to give), the toolbar buttons follow the surface edited
   * last, and both fall back to the other one when that has nothing left.
   */
  const runHistory = (dir: 'undo' | 'redo', prefer: 'body' | 'fields') => {
    if (!canEdit) return;
    const body = () => {
      if (!showBody || !editor) return false;
      if (!(dir === 'undo' ? editor.can().undo() : editor.can().redo())) return false;
      const chain = chainFromCaret(editor);
      (dir === 'undo' ? chain.undo() : chain.redo()).run();
      lastSurfaceRef.current = 'body';
      return true;
    };
    const fields = () => {
      const live = readFields();
      const step = history.next(dir);
      if (!step) return false;
      const switches = converts(step, live);
      // A conversion is taken back only after what was typed since it.
      if (switches && body()) return true;
      history.walk(dir, live);
      applyFields(step);
      // The next one is in the text's own history, if it is a text again.
      lastSurfaceRef.current = switches && step.items === null ? 'body' : 'fields';
      return true;
    };
    for (const run of prefer === 'body' ? [body, fields] : [fields, body]) {
      if (run()) return;
    }
  };

  const bodyHistory = (dir: 'undo' | 'redo') =>
    showBody &&
    (dir === 'undo' ? (editor?.can().undo() ?? false) : (editor?.can().redo() ?? false));
  const canUndo = history.canUndo || bodyHistory('undo');
  const canRedo = history.canRedo || bodyHistory('redo');

  // ----------------------------------------------------------- Keep's tips
  const settingsKnown = settings !== undefined;
  const itemsMove = isList && canEdit && !trashed;
  useLayoutEffect(() => {
    // Looked at again with every change of the list (Keep).
    if (settings && itemsMove && indentTipDue(note.items, settings.moveCheckedToBottom)) {
      tips.raise('list-indent');
    }
  }, [settings, itemsMove, note.items, tips.raise]);
  /** One more tip is only looked for as the note opens. */
  const openedRef = useRef(false);
  const openingTips: BandTipId[] = [];
  if (canEditOnline && !trashed) {
    if (note.labelIds.length > 0) openingTips.push('quick-labels');
    if (!note.pinned) openingTips.push('pin-notes');
  }
  const raiseOpeningTip = useEffectEvent(() => tips.raise(...openingTips));
  useLayoutEffect(() => {
    if (!settingsKnown || openedRef.current) return;
    openedRef.current = true;
    raiseOpeningTip();
  }, [settingsKnown]);
  const changed = (canUndo || canRedo) && canEdit && !trashed;
  useEffect(() => {
    if (changed) tips.raise('undo-redo');
  }, [changed, tips.raise]);

  // ------------------------------------------------------- grab image text
  /**
   * Keep's "Grab image text": the words of the note's pictures go to the END
   * of the note, one paragraph per line read (one item per line in a list),
   * through the same edit path as typing — so they save, sync, land in the
   * version history and come back out with Ctrl+Z. Offered on a note with a
   * picture or a drawing, where this instance runs an OCR engine.
   */
  const { data: meta } = useQuery(metaQuery);
  const canGrabImageText =
    canEdit &&
    !trashed &&
    meta?.media.ocr === true &&
    note.attachments.some((a) => a.kind === 'image' || a.kind === 'drawing');
  /** Screen-reader announcements (Keep says two things, one after the other). */
  const [announcements, setAnnouncements] = useState<{ id: number; text: string }[]>([]);
  const announceSeq = useRef(0);
  const announce = (text: string) => {
    announceSeq.current += 1;
    const id = announceSeq.current;
    setAnnouncements((list) => [...list, { id, text }]);
    setTimeout(() => setAnnouncements((list) => list.filter((a) => a.id !== id)), 7000);
  };
  const sayWhatWasLeft = useEffectEvent(() => {
    const left = takeForNote();
    if (left) announce(left);
  });
  useEffect(() => sayWhatWasLeft(), []);
  const addPictures = (files: Iterable<File>) => attachmentM.addPictures(note.id, files);
  const takesFiles = useFileDrop({
    element: popupRef,
    layer: 'note',
    main: true,
    enabled: canEdit && !onPeople,
    onFiles: (files) => void addPictures(files),
  });
  const sendToGoogleDocs = () => {
    saveTyping();
    void copyToGoogleDocs([note.id]);
  };
  const limits = useLimitNotices({
    copyToGoogleDocs: google.available ? sendToGoogleDocs : undefined,
    deleteChecked: () => checklistRef.current?.deleteChecked(),
    announce,
  });
  limitsRef.current = limits;

  // --------------------------------------------- showing and hiding checkboxes
  /** The conversion made here that is not on screen yet. */
  const conversionRef = useRef<Conversion | null>(null);
  /**
   * Shows or hides the checkboxes. Like any edit, it is on screen at once and
   * goes to the server behind what was typed before it, which leaves first: no
   * word misses the list (Keep, which converts on the spot).
   */
  const convert = (change: Omit<ConvertVars, 'id' | 'how'>, then: Partial<Conversion> = {}) => {
    saveTyping();
    const conversion: Conversion = {
      before: readFields(),
      caret: false,
      byKey: false,
      again: false,
      ...then,
    };
    conversionRef.current = conversion;
    if (then.deleteChecked) m.deleteChecked.mutate(note.id);
    writeNote(queryClient, noteMutationKeys.convert, { id: note.id, ...change }).catch(
      (err: unknown) => {
        if (conversionRef.current === conversion) conversionRef.current = null;
        // The snackbar is out of a screen reader's reach while the note is open.
        const refused = convertRefusal(err);
        if (refused) announce(refused);
      },
    );
  };
  const hideCheckboxes = useHideCheckboxes(
    () => checklistRef.current?.hasChecked() ?? false,
    ({ deleteChecked, byKey }) => convert({ to: 'text' }, { deleteChecked, byKey, caret: byKey }),
  );
  /** Ctrl+Shift+8 (or 9). Pressed twice in a row, it ends where it started. */
  const toggleListByKeys = () => {
    if (conversionRef.current) conversionRef.current.again = !conversionRef.current.again;
    else if (isList) hideCheckboxes.request({ byKey: true });
    else convert({ to: 'list' }, { byKey: true, caret: true });
  };
  const shownTypeRef = useRef(note.type);
  // The note has changed type, by the hand of this person or of another.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the change of type is the only trigger
  useLayoutEffect(() => {
    if (shownTypeRef.current === note.type) return;
    shownTypeRef.current = note.type;
    const made = conversionRef.current;
    conversionRef.current = null;
    limits.text(false);
    if (made?.before !== null) {
      // The text that comes back is the list's: nothing typed before is behind it.
      if (editor && !isList) {
        newBody(editor, note.bodyHtml);
        bodyEmptyRef.current = editor.isEmpty;
      }
      history.converted(made?.before ?? null);
      lastSurfaceRef.current = 'fields';
    }
    // What Keep says: the shortcut, and then any conversion.
    if (made?.byKey) announce(t(isList ? 'checkboxesShown' : 'checkboxesHidden'));
    announce(t(isList ? 'convertedToList' : 'convertedToText'));
    if (made?.caret) {
      if (isList) checklistRef.current?.startTyping();
      else if (editor) focusBody(editor, 'end');
    }
    if (made?.again) toggleListByKeys();
  }, [note.type]);
  const grabbingRef = useRef(false);
  /**
   * The words of each picture: from the server, or — with no connection —
   * from what this device already holds, the way Keep grabs offline from the
   * text it has already read. Null when they cannot be had.
   */
  const readPictureTexts = async (): Promise<string[] | null> => {
    try {
      const { images } = await grabImageTextApi(note.id);
      return images.map((image) => image.text);
    } catch (err) {
      if (err instanceof ApiError) return null;
      const pictures = selectImageStack(note.attachments);
      if (pictures.some((a) => a.kind !== 'image' || a.textStatus !== 'done')) return null;
      return pictures.map((a) => a.text ?? '');
    }
  };
  /** Keep's grab messages are snackbars. */
  const grabMessage = (text: string) => {
    show({ message: text });
    // Said twice on purpose: the snackbar is outside the modal dialog, so a
    // screen reader inside the note only hears its own live region.
    announce(text);
  };
  const grabImageText = async () => {
    if (grabbingRef.current) return;
    grabbingRef.current = true;
    try {
      const texts = await readPictureTexts();
      // Keep refuses the whole grab when any picture gives no words, with the
      // one message it has for a picture it could not read.
      if (!texts || texts.length === 0 || texts.some((text) => text.trim() === '')) {
        grabMessage(t('grabImageTextFailed'));
        return;
      }
      const lines = texts
        .flatMap((text) => text.split('\n'))
        .map((line) => line.trim())
        .filter((line) => line !== '');
      // All of it or nothing: a note that would run over its limit stays as it
      // is (Keep's script, 2026-12-22).
      const fits = isList
        ? checklistRef.current?.appendItems(lines) === true
        : `${htmlToPlainText(editor?.getHTML() ?? '')}\n${lines.join('\n')}`.length <=
          LIMITS.noteBodyTextMax;
      if (!fits) {
        grabMessage(t('noteTooLarge'));
        return;
      }
      grabMessage(t('imageTextGrabbed'));
      if (!isList && editor) {
        const paragraphs = lines.map((text) => ({
          type: 'paragraph',
          content: [{ type: 'text', text }],
        }));
        const end = editor.state.doc.content.size;
        // An empty body is replaced rather than followed, so the note does not
        // start with the blank paragraph it was holding open.
        if (editor.isEmpty) {
          editor.chain().focus().insertContentAt({ from: 0, to: end }, paragraphs).run();
        } else {
          editor.chain().focus('end').insertContentAt(end, paragraphs).run();
        }
      }
      announce(t('newTextAddedToEnd'));
    } finally {
      grabbingRef.current = false;
    }
  };

  // Counted off the plain text the server derives, so the "/ 20,000" the user
  // sees is the same number the body limit is enforced against.
  const bodyText = useEditorState({
    editor,
    selector: ({ editor: ed }) => (ed ? htmlToPlainText(ed.getHTML()) : ''),
  });
  const counted = countedText(isList, note.items, bodyText, showBody);
  const trimmed = counted.trim();
  const { words } = countBody(counted);

  // ------------------------------------------------------------------- AI
  /**
   * Summaries and titles are offered for notes long enough to need one, and
   * only to someone who can write the answer in. The note's pending edits are
   * saved first, so the provider reads what is on the screen.
   */
  const aiOffered = ai.chat && canEdit && !trashed && !note.locked;
  const longEnough =
    (titleRef.current?.value ?? note.title).length + trimmed.length >= LIMITS.aiAssistMinChars;
  const openAi = (action: AiNoteAction) => {
    saveTyping();
    setAiAction(action);
  };
  /**
   * The title goes in as if typed: one undo step, saved by the autosave's own
   * debounce. Not flushed at once — the dirty flag is what keeps the remote
   * merge below from writing the server's older value back over it.
   */
  const applyAiTitle = (text: string) => {
    titleRef.current?.write(text);
    autosave.markDirty('title', text);
    lastSurfaceRef.current = 'fields';
    history.record({ title: text, items: readFields().items }, `ai-title-${Date.now()}`);
  };
  /**
   * The summary goes on top of the body as plain paragraphs, through TipTap:
   * its undo takes it back out, and the autosave writes it like typing would
   * (debounced, for the same reason as the title).
   */
  const applyAiSummary = (text: string) => {
    if (!editor || !showBody) return;
    const paragraphs = text
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p !== '')
      .map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] }));
    editor
      .chain()
      .focus('start')
      .insertContentAt(0, [...paragraphs, { type: 'paragraph' }])
      .run();
  };

  // ------------------------------------------------------------------- find
  /**
   * Ctrl+F inside the open note — the search Keep spent 13 years without.
   *
   * Matches are counted over the whole note in reading order (title, then body
   * or items) and `step` walks them, unbounded: the index is taken modulo the
   * total, so it wraps at both ends and survives the total changing under it.
   * Only the body can highlight the matched words themselves — title and items
   * are native textareas, where the highlight can only be the field.
   */
  const [find, setFind] = useState({ open: false, query: '', step: 0 });
  const findQuery = find.open ? find.query : '';

  // The title is an uncontrolled textarea, so the DOM node holds the live
  // value. It is read during render on purpose: the bar re-renders on every
  // keystroke of the query, which is the only moment this can matter.
  const titleHits = findInText(titleRef.current?.value ?? note.title, findQuery).length;

  // Item hits in the order the rows are shown, so Enter walks the note the way
  // it reads (the completed section sits at the bottom, per the setting).
  const itemHits = useMemo(() => {
    if (!isList || findQuery === '') return [];
    const rows = note.items.map((i) => ({ ...i, key: i.id }));
    const { unchecked, checked } = displayGroups(rows, settings?.moveCheckedToBottom ?? true);
    return [...unchecked, ...checked]
      .map((r) => ({ id: r.id ?? '', count: findInText(r.text, findQuery).length }))
      .filter((r) => r.count > 0);
  }, [isList, findQuery, note.items, settings?.moveCheckedToBottom]);

  const bodyHits =
    useEditorState({ editor, selector: ({ editor: ed }) => (ed ? findMatchCount(ed) : 0) }) ?? 0;
  // Reading order: title, body (a mixed note's text), items.
  const shownBodyHits = showBody ? bodyHits : 0;
  const findTotal =
    titleHits + shownBodyHits + (isList ? itemHits.reduce((n, r) => n + r.count, 0) : 0);
  const findIndex = findTotal === 0 ? -1 : ((find.step % findTotal) + findTotal) % findTotal;
  const titleIsCurrent = findIndex >= 0 && findIndex < titleHits;
  const bodyIndex =
    showBody && findIndex >= titleHits && findIndex < titleHits + shownBodyHits
      ? findIndex - titleHits
      : -1;
  const currentItemId = (() => {
    if (!isList || findIndex < titleHits + shownBodyHits) return null;
    let rest = findIndex - titleHits - shownBodyHits;
    for (const hit of itemHits) {
      if (rest < hit.count) return hit.id;
      rest -= hit.count;
    }
    return null;
  })();
  const checklistFind = useMemo(
    () => ({ hits: new Set(itemHits.map((h) => h.id)), current: currentItemId }),
    [itemHits, currentItemId],
  );

  /** What had the focus in the note as the bar opened. */
  const beforeFindRef = useRef<Element | null>(null);
  const openFind = () => {
    if (!find.open) {
      const from = document.activeElement;
      beforeFindRef.current = popupRef.current?.contains(from) ? from : null;
    }
    setFind((f) => ({ open: true, query: f.query, step: 0 }));
    // Already open (a second Ctrl+F): the bar is mounted, so its own focus
    // effect will not run again.
    const input = popupRef.current?.querySelector<HTMLInputElement>('[data-find-input]');
    input?.focus();
    input?.select();
  };
  openFindRef.current = openFind;

  /** The bar goes, and the cursor is back in the note: on the match it was at, or where it was. */
  const closeFind = () => {
    setFind((f) => ({ ...f, open: false }));
    const match = editor?.isEditable && bodyIndex >= 0 ? currentMatch(editor) : null;
    if (editor && match) {
      editor.commands.setTextSelection(match);
      editor.view.focus();
      return;
    }
    const before = beforeFindRef.current;
    const back = before instanceof HTMLElement && before.isConnected ? before : popupRef.current;
    back?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (editor) applyFind(editor, showBody ? findQuery : '', bodyIndex);
  }, [editor, showBody, findQuery, bodyIndex]);

  // Bring the current match into view — a decorated word in the body, the
  // whole field for the title and the checklist rows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the extra deps are the trigger — the element to scroll to is found in the DOM, which the query and the index have just moved
  useEffect(() => {
    if (!find.open) return;
    popupRef.current
      ?.querySelector('.find-match-current, [data-find-current="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [find.open, findIndex, findQuery]);

  // Collaborator edits merge into the open editor, field-level LWW: only
  // non-dirty, unfocused surfaces update (dirty/focused fields win locally;
  // in-flight own PATCHes are excluded so the ack echo can't revert them).
  // Leaving a field saves it, and the note of this render is then the one from
  // before: put back, it would take the typing off the screen and out of the undo.
  const savedNote = !m.patchContent.isPending;
  useEffect(() => {
    // Dirty tracking guards typing; a focused-but-clean title merges with
    // its caret preserved (the dialog autofocuses the title on open).
    if (savedNote && !autosave.isDirty('title') && !contentUnderWay(queryClient, note.id))
      titleRef.current?.write(note.title);
  }, [note.id, note.title, autosave, savedNote, queryClient]);

  useEffect(() => {
    if (
      showBody &&
      editor &&
      savedNote &&
      !autosave.isDirty('bodyHtml') &&
      !contentUnderWay(queryClient, note.id) &&
      // The body holds the caret from the moment a note opens (Keep), so a
      // collaborator's edit merges into a focused body too — as long as this
      // session has not typed in it, with the caret kept where it was.
      (!editor.isFocused || !bodyTouchedRef.current) &&
      // Compared as texts, not as html: the server writes nothing where the
      // editor has "<p></p>", and tight list items where it has paragraphs.
      !bodyReads(editor, note.bodyHtml)
    ) {
      mergeBody(editor, note.bodyHtml);
      bodyEmptyRef.current = editor.isEmpty;
    }
  }, [showBody, editor, note.id, note.bodyHtml, autosave, savedNote, queryClient]);

  // A brand-new text note (mobile FAB) starts writing in the body, like Keep.
  useEffect(() => {
    if (isNew && !isList && canEdit && editor) focusBody(editor, 'end');
  }, [isNew, isList, canEdit, editor]);

  /**
   * Untouched-note discard (mobile FAB creates the note before the editor
   * opens). Emptiness reads live sources — the DOM title, TipTap's own update
   * stream and the list's last step — because autosave may not have flushed
   * yet; everything else comes from the freshest render of the note.
   */
  const typedItemsRef = useRef<readonly HistoryItem[] | null>(null);
  const noteSnapRef = useRef(note);
  noteSnapRef.current = note;
  const discardedRef = useRef(false);

  const discardUntouched = (): boolean => {
    if (discardedRef.current || !isNew) return false;
    // Closing the note mid-recording keeps the take (the recorder stops on
    // unmount), so this note is about to receive an attachment.
    if (recordedRef.current || recordingRef.current) return false;
    const n = noteSnapRef.current;
    if (n.trashedAt !== null) return false;
    const titleEmpty = (titleRef.current?.value ?? n.title).trim() === '';
    // What was typed last may not be on the note yet, nor in the list another
    // device's items.
    const items = [...n.items, ...(typedItemsRef.current ?? [])];
    const bodyEmpty = isListRef.current
      ? items.every((i) => i.text.trim() === '') && (!showBodyRef.current || bodyEmptyRef.current)
      : bodyEmptyRef.current;
    // A label alone is not content, as in the composer.
    if (!titleEmpty || !bodyEmpty || n.attachments.length > 0 || n.reminder) return false;
    discardedRef.current = true;
    show({ message: t('notes:emptyNoteDiscarded') });
    board.unmake([n.id]);
    return true;
  };

  // Android back / swipe closes by history pop (this component just unmounts),
  // so the discard must also run from unmount cleanup. A cleanup while the
  // URL still points at this note is NOT a close — that is StrictMode's dev
  // remount (or a re-key) — so only a URL that moved on counts.
  const discardRef = useRef(discardUntouched);
  discardRef.current = discardUntouched;
  useEffect(() => {
    const id = noteIdRef.current;
    return () => {
      if (currentNoteId() === id) return;
      void discardRef.current();
    };
  }, []);

  const flushAndClose = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    onLeave();
    if (discardUntouched()) {
      onClose();
      return;
    }
    saveTyping();
    animateClose(onClose);
  };

  /** Over to the people the note is shared with, and back (Keep). */
  const openShare = () => {
    if (extras) return setShowShare(true);
    const popup = popupRef.current;
    // What was typed goes first: whoever takes themselves off cannot save after.
    saveTyping();
    placeHeldRef.current = true;
    switchView(popup, {
      show: () => {
        if (closingRef.current) return;
        setShowShare(true);
        formatting.restart(null);
      },
      shown: () => {
        shareBoxRef.current?.focusTarget()?.focus({ preventScroll: true });
        if (popup) setSheetTop(popup, Number.parseFloat(popup.style.top));
      },
      grows: false,
    });
  };
  const closeShare = () => {
    const popup = popupRef.current;
    switchView(popup, {
      show: () => setShowShare(false),
      settled: () => {
        placeHeldRef.current = false;
        if (popup) placeEditorDialog(popup);
        shareButtonRef.current?.focus();
      },
    });
  };

  /** What takes the note out of the view underneath closes it as well (Keep). */
  const saveAndClose = () => {
    saveTyping();
    onClose();
  };
  const toggleArchive = () => {
    saveAndClose();
    if (note.archived) board.unarchive([note]);
    else board.archive([note]);
  };
  const togglePin = () => board.togglePin([note], announce);
  /** Onto the template shelf, or off it. */
  const toggleTemplate = () => {
    saveAndClose();
    board.toggleTemplate(note);
  };
  /** "Delete note"; one that others are on asks first. */
  const deleteNote = () => {
    if (board.asksFirst([note])) return setAskDelete(true);
    saveAndClose();
    board.trash([note]);
  };
  const actOnNote = !trashed && !offlineLocked && !onPeople;
  noteKeysRef.current = {
    // Keep's `e` only ever archives; the extras' goes both ways.
    archive: () => actOnNote && (extras || !note.archived) && toggleArchive(),
    pin: () => actOnNote && togglePin(),
    remove: () => actOnNote && deleteNote(),
  };

  // ------------------------------------------------------- mixed notes (R13)
  /**
   * "Add checkboxes": a checklist under the text, which stays as it is — a
   * mixed note. Keep's "Show checkboxes" (which turns the text into the items)
   * is still there beside it.
   */
  const addCheckboxes = () => convert({ to: 'list', keepText: true }, { caret: true });
  /** "Add text": a text field above a list's checklist. */
  const addText = () => {
    // The instance may still hold the text the note had before it became a
    // list; what the field opens with is the note's own (blank) body.
    if (editor) newBody(editor, note.bodyHtml);
    bodyEmptyRef.current = true;
    setListBodyOpen(true);
    focusBodyRef.current = true;
  };
  /** The text takes the caret once it is on screen. */
  const focusBodyRef = useRef(false);
  useLayoutEffect(() => {
    if (!focusBodyRef.current || !editor) return;
    focusBodyRef.current = false;
    focusBody(editor, 'end');
  });

  /** The note as it reads right now, including edits the autosave still owes. */
  const currentNote = (): FullNote => ({
    ...note,
    title: titleRef.current?.value ?? note.title,
    bodyHtml: showBody && editor ? editor.getHTML() : note.bodyHtml,
    items: (
      checklistRef.current?.snapshot().map(({ key, ...item }) => ({ ...item, id: key })) ?? [
        ...note.items,
      ]
    ).sort(comparePositions),
  });

  const shareNote = () => {
    const live = currentNote();
    const body = [
      live.bodyHtml ? htmlToShareText(live.bodyHtml) : '',
      isList ? live.items.map((i) => `${i.checked ? '☑' : '☐'} ${i.text}`).join('\n') : '',
    ]
      .filter((part) => part !== '')
      .join('\n\n');
    const text = live.title ? `${live.title}\n\n${body}` : body;
    void navigator.share({ text }).catch(() => undefined);
  };

  const isDefaultColor = note.color === 'default';
  const hasPictures = selectImageStack(note.attachments).length > 0;
  const others = useNotePeople(note);
  const hasChips = note.reminder !== null || note.labelIds.length > 0 || others.length > 0;
  const previews = useNoteLinkPreviews(note);
  // Keep's bar gives up its margins on a note that is nothing but pictures or
  // link previews, as on its card (MATRIX CARD-13, CARD-17).
  const tightToolbar = isPictureOnly(note) || isLinksOnly(note, previews);
  /** "Remove" on link previews: they stay off this note, with Undo (Keep). */
  const removePreviews = (urls: string[]) => {
    const before = note.hiddenLinks ?? [];
    const save = (hiddenLinks: string[]) =>
      m.patchContent.mutate({ id: note.id, patch: { hiddenLinks } });
    save([...before, ...urls].slice(-LIMITS.hiddenLinksMax));
    const message = t('notes:linkPreviewsRemoved', { count: urls.length });
    show({ message, actionLabel: t('common:undo'), onAction: () => save(before) });
    announce(message);
  };
  /** Keep answers a click on a trashed note's words with the way back to them. */
  const explainTrash = (e: MouseEvent) => {
    if (!trashed || (e.target as HTMLElement).closest('a, button')) return;
    show({
      message: t('trash:cantEdit'),
      ...(offlineLocked
        ? {}
        : { actionLabel: t('trash:restore'), onAction: () => board.restore([note]) }),
    });
    announce(t('trash:cantEdit'));
  };

  /**
   * Where the focus lands on open. Left to itself, Base UI takes the first
   * tabbable thing in the popup — which on a note that leads with a picture is
   * that picture's button, ringed and scrolled into view. The title is the
   * honest destination; opening by touch keeps the focus on the popup, so
   * tapping a note on a phone never summons the keyboard.
   */
  const initialFocus = (openType: string) => {
    if (onPeople) return shareBoxRef.current?.focusTarget() ?? popupRef.current;
    if (openType === 'touch') return popupRef.current;
    if (!canEdit) return titleRef.current?.element ?? null;
    if (isList) {
      const first = popupRef.current?.querySelector<HTMLElement>(
        `[role="textbox"][aria-label="${CSS.escape(t('listItemName'))}"][contenteditable="true"]`,
      );
      return first ?? titleRef.current?.element ?? null;
    }
    return (editor?.view.dom as HTMLElement | undefined) ?? titleRef.current?.element ?? null;
  };

  /** Keep's links are inert in an open note, except here for who may only read it. */
  const liveLinks = viewOnly && !trashed && !offlineLocked;
  const bodyField = (
    <EditorContent
      editor={editor}
      className="note-editor"
      data-live-links={liveLinks || undefined}
    />
  );

  return (
    <Dialog.Root
      open
      // Focus is trapped, but the page lock is Keep's own (below): Base UI's
      // keeps the scrollbar's gutter, Keep lets the scrollbar go. Without this
      // Base UI also locks the page, saves the editor's lock as the page's
      // own, and restores it on close (the board then cannot scroll). Under
      // the viewer the trap lets go, or it would pull the focus back in.
      modal={covered ? false : 'trap-focus'}
      onOpenChange={(open, details) => {
        // A press on the viewer is outside this popup, but it is not a way out
        // of the note.
        if (open || covered) return;
        // Escape and a press beside the people close the note as well (Keep),
        // once it is said what becomes of the changes.
        if (onPeople && shareBoxRef.current?.ask()) details.cancel();
        else flushAndClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop
          ref={backdropRef}
          inert={covered}
          // Under the viewer Keep lightens the note's scrim to black at 19%
          // (#000 at 32% in a layer at 60%), leaving the veil to darken.
          className={`editor-scrim fixed inset-0 z-40 max-md:hidden ${
            covered ? 'bg-[rgb(0_0_0/0.192)]' : 'bg-(--k-editor-scrim)'
          }`}
        />
        <Dialog.Popup
          ref={attachPopup}
          inert={covered}
          // `inert` already hides it from assistive technology; said outright
          // so no tool takes the note for a second dialog under the viewer.
          aria-hidden={covered || undefined}
          initialFocus={initialFocus}
          aria-label={onPeople ? t('sharing:title') : note.title || t('notePlaceholder')}
          data-note-color={note.color}
          // 600px wide with 16px of page either side at least; below 600px
          // Keep runs it edge to edge.
          className={`group/editor fixed inset-0 z-40 flex flex-col pt-[env(safe-area-inset-top)] outline-none md:inset-auto md:rounded-lg md:border md:pt-0 md:shadow-(--elevation-3) md:transition-[top] md:duration-[130ms] ${
            compact
              ? 'md:left-0 md:w-full'
              : 'md:left-[max(16px,calc(50%-300px))] md:w-[min(600px,calc(100%-32px))]'
          } ${
            // The note stays as it is under its people, out of sight.
            onPeople ? '[&>:not([data-people])]:hidden' : 'md:max-h-[calc(100vh-90px)]'
          }`}
          style={{
            background: `var(--note-${note.color})`,
            borderColor: isDefaultColor ? 'var(--outline)' : 'transparent',
          }}
          // Before the text's own editor, which takes these two keys even when
          // its history has nothing to give.
          onKeyDownCapture={(e) => {
            const key = noteKey(e);
            // Nothing to undo into a note that takes no input (offline, view-only).
            if ((key !== 'undo' && key !== 'redo') || !canEdit || onPeople) return;
            const target = e.target as HTMLElement;
            // A field of a menu or a dialog over the note has an undo of its own.
            if (!e.currentTarget.contains(target)) return;
            const inBody = editor?.view.dom.contains(target) === true;
            if (inBody && (key === 'undo' ? editor?.can().undo() : editor?.can().redo())) return;
            // The title's native undo would fight this one, and the item
            // fields turn the browser's off, so theirs does nothing at all.
            e.preventDefault();
            e.stopPropagation();
            const inField = target.isContentEditable || target.tagName === 'TEXTAREA';
            runHistory(key, inBody ? 'body' : inField ? 'fields' : lastSurfaceRef.current);
          }}
          onPasteCapture={(e) => {
            const pictures = canEdit && !onPeople ? pastedPictures(e) : [];
            if (pictures.length > 0) void addPictures(pictures);
          }}
          onKeyDown={(e) => {
            const key = noteKey(e);
            if (onPeople) {
              // Ctrl+Enter ends it with a Save; a question over it has keys of its own.
              if (e.key === 'Escape' || (key !== 'close' && key !== 'save')) return;
              if (!e.currentTarget.contains(e.target as Node)) return;
              e.preventDefault();
              e.stopPropagation();
              shareBoxRef.current?.save();
            } else if (key === 'close') {
              e.preventDefault();
              e.stopPropagation();
              flushAndClose();
            } else if (key === 'list' && canEdit) {
              e.preventDefault();
              toggleListByKeys();
            } else if (key === 'clearFormatting' && canEdit && editor) {
              e.preventDefault();
              editor.chain().focus().unsetAllMarks().clearNodes().run();
            } else if (key === 'toolbar') {
              e.preventDefault();
              toolbarRef.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
            } else if (key === 'save') {
              e.preventDefault();
              saveTyping();
            }
          }}
        >
          <NoteBackgroundArt background={note.background} />
          <DropCover shown={takesFiles} color={note.color} />
          <SentBand note={note} />
          {tips.tip === 'pin-notes' && <TipBand tip={tips.tip} onGone={tips.lower} />}

          {/* Mobile top bar: back + pin / reminder / archive (Keep-app chrome). */}
          <div className="flex flex-none items-center px-1.5 pt-1.5 pb-0.5 md:hidden">
            <IconButton
              svg={arrowBackSvg}
              label={t('common:back')}
              size={44}
              iconSize={22}
              className="text-on-surface"
              onClick={flushAndClose}
            />
            {/* The desktop badge lives in the bottom bar, which is hidden here. */}
            {viewOnly && !trashed && (
              <span className="pl-1 text-on-surface-variant text-sm">{t('sharing:viewOnly')}</span>
            )}
            {!trashed && (
              <div className="ml-auto flex items-center gap-2 pr-1">
                <MobileAction
                  svg={pinGlyph(note.pinned, false)}
                  label={note.pinned ? t('notes:unpinNote') : t('notes:pinNote')}
                  active={note.pinned}
                  onClick={togglePin}
                />
                <MobileAction
                  svg={addAlertSvg}
                  label={t('reminders:addReminder')}
                  onClick={() => setSheet('reminder')}
                />
                <MobileAction
                  svg={archiveSvg}
                  label={note.archived ? t('notes:unarchiveNote') : t('notes:archiveNote')}
                  active={note.archived}
                  onClick={toggleArchive}
                />
              </div>
            )}
          </div>

          {find.open && (
            <FindBar
              query={find.query}
              onQuery={(query) => setFind({ open: true, query, step: 0 })}
              total={findTotal}
              index={findIndex}
              onNext={() => setFind((f) => ({ ...f, step: f.step + 1 }))}
              onPrev={() => setFind((f) => ({ ...f, step: f.step - 1 }))}
              onClose={closeFind}
            />
          )}

          {recorder.status !== 'idle' && (
            <AudioRecorderBar
              status={recorder.status}
              seconds={recorder.seconds}
              onStop={recorder.stop}
              onCancel={recorder.cancel}
            />
          )}

          {/* Everything between the bars scrolls as one, chips and previews
              included, so the note grows to show a picture and reads on below
              it (Keep) instead of peering at it through a fixed window. */}
          <div ref={attachScroll} className="min-h-0 flex-1 overflow-y-auto">
            <div className="relative flex min-h-full flex-col">
              {/* The pin hangs from the note's top-right corner and scrolls with
                it: over the first picture where there is one, over the title
                otherwise. The keyboard comes to it before both (Keep). */}
              {!trashed && (
                // Keep dims the pin a step further while the pointer is over the note.
                <div
                  className={`absolute top-3 z-10 opacity-71 transition-opacity duration-[218ms] ease-in group-hover/editor:opacity-54 max-md:hidden ${compact ? 'right-[15px]' : 'right-5'}`}
                >
                  {offlineLocked ? (
                    <LockedIconButton
                      svg={pinGlyph(note.pinned, hasPictures)}
                      label={note.pinned ? t('notes:unpinNote') : t('notes:pinNote')}
                      iconSize={24}
                    />
                  ) : (
                    <IconButton
                      svg={pinGlyph(note.pinned, hasPictures)}
                      label={note.pinned ? t('notes:unpinNote') : t('notes:pinNote')}
                      size={34}
                      iconSize={24}
                      bare
                      className={cardButtonClass}
                      onClick={togglePin}
                    />
                  )}
                </div>
              )}
              {/* Keep says it here alone: a card with nothing in it stays blank. */}
              {trashed && isEmptyNote(note) && (
                <p className="absolute top-0 left-0 cursor-default px-[15px] pt-[30px] font-display text-[22px] text-on-surface-variant leading-7">
                  {t('notes:emptyNote')}
                </p>
              )}
              <NoteImages note={note} editable={canEdit} viewable />
              <div className="flex flex-none items-start">
                <TitleField
                  handleRef={titleRef}
                  defaultValue={note.title}
                  // In the Trash and offline Keep takes the hint away along with the typing.
                  placeholder={canEdit ? t('titlePlaceholder') : ''}
                  label={t('titlePlaceholder')}
                  readOnly={!canEdit}
                  links={links}
                  onClick={explainTrash}
                  onChange={(value) => {
                    autosave.markDirty('title', value);
                    limits.title(value.length);
                    lastSurfaceRef.current = 'fields';
                    history.record({ title: value, items: readFields().items }, 'title');
                  }}
                  onLeave={() => {
                    if (isList && !listBody) checklistRef.current?.enter();
                    else if (editor) focusBody(editor, 'start');
                  }}
                  onFocus={() => {
                    limits.text(false);
                    if (canEdit) limits.titleCaret(titleRef.current?.value.length ?? 0);
                  }}
                  onBlur={() => {
                    autosave.flush();
                    limits.titleCaret(null);
                  }}
                  found={titleHits > 0 ? (titleIsCurrent ? 'current' : 'hit') : undefined}
                  className="px-4 pt-4 font-display text-[20px] text-on-surface leading-6 tracking-[0.125px] placeholder:font-medium placeholder:text-(--k-composer-hint) max-md:pb-2"
                />
              </div>

              {/* biome-ignore lint/a11y/noStaticElementInteractions: tapping the empty area below the text focuses the body (mobile) */}
              {/* biome-ignore lint/a11y/useKeyWithClickEvents: pointer affordance only — keyboard users are already inside the editor */}
              <div
                // Lists run edge to edge, as Keep's rows do; text keeps the 16px gutter.
                className={`min-h-[42px] flex-1 pt-3 ${isList ? 'pb-0' : 'px-4 pb-1'}`}
                onClickCapture={interceptNoteLink}
                onClick={(e) => {
                  explainTrash(e);
                  if (!isList && canEdit && editor && e.target === e.currentTarget)
                    focusBody(editor, 'end');
                }}
              >
                {isList ? (
                  <>
                    {/* A mixed note's text, above its checklist (DECISIONS #72). */}
                    {listBody && <div className="px-4 pb-2">{bodyField}</div>}
                    <ChecklistEditor
                      noteId={note.id}
                      items={note.items}
                      collapsed={note.completedCollapsed ?? false}
                      onCollapse={(completedCollapsed) =>
                        m.patchState.mutate({ id: note.id, patch: { completedCollapsed } })
                      }
                      readOnly={!canEdit}
                      offlineLocked={offlineLocked}
                      moveCheckedToBottom={settings?.moveCheckedToBottom ?? true}
                      addItemsToBottom={settings?.addItemsToBottom ?? true}
                      handleRef={checklistRef}
                      find={find.open ? checklistFind : undefined}
                      onStep={(items, groupKey) => {
                        typedItemsRef.current = items;
                        lastSurfaceRef.current = 'fields';
                        history.record(
                          { title: titleRef.current?.value ?? note.title, items },
                          groupKey,
                        );
                      }}
                      onFormatState={setItemFormat}
                      announce={announce}
                      limits={limits}
                      labels={links.labels}
                    />
                  </>
                ) : (
                  bodyField
                )}
              </div>

              {/* A phone shows "Edited" elsewhere, so there the row is only for
                chips, or to say that the note is in the Trash. */}
              <ChipRow className={hasChips || trashed ? '' : 'max-md:hidden'}>
                <NoteReminderChip note={note} />
                <NoteLabelChips note={note} />
                <PeopleDiscs
                  people={others}
                  onOpen={trashed || offlineLocked ? undefined : openShare}
                />
                <div
                  className={`ml-auto flex items-start gap-2 text-right ${trashed ? '' : 'max-md:hidden'}`}
                >
                  {extras && <BodyCounts words={words} chars={counted.length} lang={lang} />}
                  <span
                    className="mt-1.5 mr-1.5 cursor-default font-sans text-(--k-edited-text) text-xs leading-4 tracking-[0.3px]"
                    data-tooltip={formatCreatedTooltip(note.createdAt, lang)}
                  >
                    {(trashed || note.archived) &&
                      `${t(trashed ? 'trash:noteInTrash' : 'trash:noteInArchive')}\u00a0\u00a0•\u00a0\u00a0`}
                    {t('edited', { time: formatEdited(note.updatedAt, lang) })}
                  </span>
                </div>
              </ChipRow>
              <Recordings
                note={note}
                editable={canEdit}
                transcripts={extras ? { engineOn: meta?.media.transcription === true } : null}
              />
              <NoteFileChips note={note} editable={canEdit && !trashed} />
              <OpenLinkPreviews
                previews={previews}
                announce={announce}
                onRemove={canEdit && !trashed ? removePreviews : undefined}
              />
              <NoteBacklinks note={note} onOpen={openNote} />
              <LabelSuggestions note={note} text={`${note.title}\n${trimmed}`} />
            </div>
          </div>

          {/* The phone layer's bar runs inline above its bottom bar. */}
          {formatting.open && canEdit && editor && (
            <div className="md:hidden">
              {formatItems ? (
                <ItemFormatBar
                  state={itemFormat}
                  onFormat={(command) => checklistRef.current?.format(command)}
                  inline
                />
              ) : (
                <FormatBar editor={editor} inline />
              )}
            </div>
          )}

          <div
            data-note-toolbar=""
            // "Close" follows the text for the keyboard, and stands last (Keep);
            // where it does not fit beside the buttons, on a row under them.
            className={`relative flex flex-none flex-row-reverse flex-wrap-reverse items-center ${tightToolbar ? '' : 'my-1'} ${moreBelowShadow(moreBelow)} ${trashed ? '' : 'max-md:hidden'}`}
          >
            <button
              type="button"
              onClick={flushAndClose}
              className={`${textButtonClass} mr-[15px]`}
            >
              {t('common:close')}
            </button>
            {/* Keep floats its bar over the note, lined up with its button. */}
            {formatting.open &&
              canEdit &&
              editor &&
              !trashed &&
              (formatItems ? (
                <ItemFormatBar
                  state={itemFormat}
                  onFormat={(command) => checklistRef.current?.format(command)}
                  className="left-2"
                />
              ) : (
                <FormatBar editor={editor} className="left-2" />
              ))}
            <div ref={toolbarRef} className="flex flex-auto flex-wrap items-center">
              {trashed ? (
                offlineLocked ? (
                  <>
                    <LockedIconButton
                      svg={deleteForeverSvg}
                      label={t('trash:deleteForever')}
                      className={barGap}
                    />
                    <LockedIconButton
                      svg={restoreSvg}
                      label={t('trash:restore')}
                      className={barGap}
                    />
                  </>
                ) : (
                  <>
                    <IconButton
                      svg={deleteForeverSvg}
                      label={t('trash:deleteForever')}
                      size={34}
                      iconSize={18}
                      bare
                      className={`${cardButtonClass} ${barGap}`}
                      onClick={() => setConfirmDelete(true)}
                    />
                    <IconButton
                      svg={restoreSvg}
                      label={t('trash:restore')}
                      size={34}
                      iconSize={18}
                      bare
                      className={`${cardButtonClass} ${barGap}`}
                      onClick={() => board.restore([note])}
                    />
                  </>
                )
              ) : offlineLocked ? (
                <>
                  {viewOnly && (
                    <span className="pr-1 pl-2 text-on-surface-variant text-sm">
                      {t('sharing:viewOnly')}
                    </span>
                  )}
                  {/* Keep's offline bar: the same buttons, dimmed and inert, the
                    image one renamed; no formatting, undo or redo. */}
                  <LockedPaletteButton className={barGap} />
                  <LockedIconButton
                    svg={addAlertSvg}
                    label={t('reminders:addReminder')}
                    className={barGap}
                  />
                  <LockedIconButton
                    svg={personAddSvg}
                    label={t('sharing:collaborator')}
                    className={barGap}
                  />
                  {canEditOnline && (
                    <LockedIconButton
                      svg={imageSvg}
                      label={t('notes:imageUploadsUnavailable')}
                      className={barGap}
                    />
                  )}
                  <LockedIconButton
                    svg={archiveSvg}
                    label={note.archived ? t('notes:unarchiveNote') : t('notes:archiveNote')}
                    className={barGap}
                  />
                  <LockedIconButton svg={moreSvg} label={t('notes:more')} className={barGap} />
                </>
              ) : (
                <>
                  {viewOnly && (
                    <span className="pr-1 pl-2 text-on-surface-variant text-sm">
                      {t('sharing:viewOnly')}
                    </span>
                  )}
                  {/* Keep offers the bar on lists too: it formats the items. */}
                  {canEdit && <FormatOptionsButton formatting={formatting} gap={barGap} />}
                  <PalettePopover
                    color={note.color}
                    background={note.background}
                    onColor={(color) => m.patchState.mutate({ id: note.id, patch: { color } })}
                    onBackground={(background) =>
                      m.patchState.mutate({ id: note.id, patch: { background } })
                    }
                    triggerClassName={`${cardButtonClass} ${barGap}`}
                    triggerStyle={{ width: 34, height: 34 }}
                  />
                  <ReminderButton
                    className={`${cardButtonClass} ${barGap}`}
                    picker={(close) => <NoteReminderPicker note={note} onDone={close} />}
                  />
                  <CollaboratorButton ref={shareButtonRef} gap={barGap} onOpen={openShare} />
                  {canEdit && (
                    <IconButton
                      svg={imageSvg}
                      label={t('notes:addImage')}
                      size={34}
                      iconSize={18}
                      bare
                      className={`${cardButtonClass} ${barGap}`}
                      onClick={() => fileInputRef.current?.click()}
                    />
                  )}
                  {extras && canEdit && (
                    <IconButton
                      svg={attachFileSvg}
                      label={t('attachFile')}
                      size={34}
                      iconSize={18}
                      bare
                      className={`${cardButtonClass} ${barGap}`}
                      onClick={() => docInputRef.current?.click()}
                    />
                  )}
                  {extras && canRecord && (
                    <IconButton
                      svg={micSvg}
                      label={t('recordAudio')}
                      size={34}
                      iconSize={18}
                      bare
                      className={`${cardButtonClass} ${barGap}`}
                      // The bar owns the recording once it is running: two stops
                      // in two places is one more than there is to stop.
                      disabled={recorder.status !== 'idle'}
                      onClick={() => void recorder.start()}
                    />
                  )}
                  <IconButton
                    svg={archiveSvg}
                    label={note.archived ? t('notes:unarchiveNote') : t('notes:archiveNote')}
                    size={34}
                    iconSize={18}
                    bare
                    className={`${cardButtonClass} ${barGap}`}
                    onClick={toggleArchive}
                  />
                  <Menu.Root modal={false}>
                    <Menu.Trigger
                      ref={moreRef}
                      aria-label={t('notes:more')}
                      data-tooltip={t('notes:more')}
                      className={`${cardButtonClass} ${barGap}`}
                      style={{ width: 34, height: 34 }}
                    >
                      <Icon svg={moreSvg} size={18} />
                    </Menu.Trigger>
                    <Menu.Portal>
                      {/* Keep's editor "More" is the card's: Keep's items in Keep's
                        order, then OpenKeep's extras, and "Delete note" last,
                        under a rule. */}
                      <MenuUnderButton button={moreRef}>
                        <Menu.Popup className={keepMenuPopupClass}>
                          <Menu.Item
                            className={keepMenuItemClass}
                            onClick={() => setLabelPicker(true)}
                          >
                            {note.labelIds.length > 0
                              ? t('labels:changeLabels')
                              : t('labels:addLabel')}
                          </Menu.Item>
                          {canEdit && (
                            <Menu.Item className={keepMenuItemClass} onClick={addDrawing}>
                              {t('addDrawing')}
                            </Menu.Item>
                          )}
                          <Menu.Item
                            className={keepMenuItemClass}
                            onClick={() => {
                              saveTyping();
                              if (note.isTemplate) noteFromTemplate(note.id);
                              else void board.copy([note]);
                            }}
                          >
                            {note.isTemplate ? t('notes:useTemplate') : t('notes:makeACopy')}
                          </Menu.Item>
                          {canEdit && isList && note.items.some((i) => i.checked) && (
                            <>
                              <Menu.Item
                                className={keepMenuItemClass}
                                onClick={() => checklistRef.current?.uncheckAll()}
                              >
                                {t('uncheckAllItems')}
                              </Menu.Item>
                              <Menu.Item
                                className={keepMenuItemClass}
                                onClick={() => checklistRef.current?.deleteChecked()}
                              >
                                {t('deleteCheckedItems')}
                              </Menu.Item>
                            </>
                          )}
                          {canEdit && (
                            <Menu.Item
                              className={keepMenuItemClass}
                              onClick={() => {
                                if (isList) hideCheckboxes.request();
                                else convert({ to: 'list' });
                              }}
                            >
                              {isList ? t('hideCheckboxes') : t('showCheckboxes')}
                            </Menu.Item>
                          )}
                          {canGrabImageText && (
                            <Menu.Item
                              className={keepMenuItemClass}
                              onClick={() => void grabImageText()}
                            >
                              {t('grabImageText')}
                            </Menu.Item>
                          )}
                          {google.available && (
                            <Menu.Item className={keepMenuItemClass} onClick={sendToGoogleDocs}>
                              {t('copyToGoogleDocs')}
                            </Menu.Item>
                          )}
                          {thing && canEdit && (
                            <Menu.Item
                              className={keepMenuItemClass}
                              onClick={() => board.takeOutOf(thing, [note])}
                            >
                              {t('search:removeFromResults')}
                            </Menu.Item>
                          )}
                          <Menu.Item
                            className={keepMenuItemClass}
                            onClick={() => setShowVersions(true)}
                          >
                            {t('versionHistory')}
                          </Menu.Item>
                          {aiOffered && longEnough && !isList && (
                            <Menu.Item
                              className={keepMenuItemClass}
                              onClick={() => openAi('summarize')}
                            >
                              {t('ai:summarize')}
                            </Menu.Item>
                          )}
                          {aiOffered && longEnough && (
                            <Menu.Item
                              className={keepMenuItemClass}
                              onClick={() => openAi('title')}
                            >
                              {t('ai:suggestTitle')}
                            </Menu.Item>
                          )}
                          {/* Text and a checklist in one note: an OpenKeep extra (R13),
                            first among the extras, nearest Keep's checkbox item. */}
                          {extras && canEdit && !isList && (
                            <Menu.Item className={keepMenuItemClass} onClick={addCheckboxes}>
                              {t('addCheckboxes')}
                            </Menu.Item>
                          )}
                          {extras && canEdit && isList && !listBody && (
                            <Menu.Item className={keepMenuItemClass} onClick={addText}>
                              {t('addText')}
                            </Menu.Item>
                          )}
                          {extras && (
                            <>
                              <Menu.Item className={keepMenuItemClass} onClick={toggleTemplate}>
                                {note.isTemplate
                                  ? t('notes:removeFromTemplates')
                                  : t('notes:saveAsTemplate')}
                              </Menu.Item>
                              <Menu.Item className={keepMenuItemClass} onClick={openFind}>
                                {t('findInNote')}
                              </Menu.Item>
                              <Menu.Item className={keepMenuItemClass} onClick={toggleProtection}>
                                {note.locked ? t('notes:removeProtection') : t('notes:protectNote')}
                              </Menu.Item>
                              <Menu.Item
                                className={keepMenuItemClass}
                                onClick={() => {
                                  saveTyping();
                                  downloadNoteMarkdown(currentNote());
                                }}
                              >
                                {t('downloadMarkdown')}
                              </Menu.Item>
                              <Menu.Item
                                className={keepMenuItemClass}
                                onClick={() => {
                                  saveTyping();
                                  printNote(currentNote());
                                }}
                              >
                                {t('print')}
                              </Menu.Item>
                            </>
                          )}
                          <Menu.Item className={keepMenuLastItemClass} onClick={deleteNote}>
                            {isMine ? t('notes:deleteNote') : t('notes:removeMyself')}
                          </Menu.Item>
                        </Menu.Popup>
                      </MenuUnderButton>
                    </Menu.Portal>
                  </Menu.Root>
                  {canEdit && (
                    <>
                      <IconButton
                        svg={undoSvg}
                        label={t('undo')}
                        size={34}
                        iconSize={18}
                        bare
                        className={`${cardButtonClass} ${barGap}`}
                        disabled={!canUndo}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => runHistory('undo', lastSurfaceRef.current)}
                      />
                      <IconButton
                        svg={redoSvg}
                        label={t('redo')}
                        size={34}
                        iconSize={18}
                        bare
                        className={`${cardButtonClass} ${barGap}`}
                        disabled={!canRedo}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => runHistory('redo', lastSurfaceRef.current)}
                      />
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {tips.tip && tips.tip !== 'pin-notes' && (
            <TipBand key={tips.tip} tip={tips.tip} onGone={tips.lower} />
          )}
          <div aria-live="polite" className="sr-only">
            {announcements.map((a) => (
              <p key={a.id}>{a.text}</p>
            ))}
          </div>

          {/* Mobile bottom bar: add / palette / format on the left, ⋮ right. */}
          {!trashed && (
            <div className="flex flex-none items-center gap-2 px-3 pt-1 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden">
              {canEdit && (
                <MobileAction
                  round
                  svg={addBoxSvg}
                  label={t('addToNote')}
                  onClick={() => setSheet('add')}
                />
              )}
              <MobileAction
                round
                svg={paletteSvg}
                label={t('notes:backgroundOptions')}
                onClick={() => setSheet('palette')}
              />
              {canEdit && (
                <MobileAction
                  round
                  svg={formatSvg}
                  label={t('formattingOptions')}
                  active={formatting.open}
                  onClick={() => formatting.setOpen(!formatting.open)}
                />
              )}
              <div className="ml-auto">
                <MobileAction
                  round
                  svg={moreSvg}
                  label={t('notes:more')}
                  onClick={() => setSheet('more')}
                />
              </div>
            </div>
          )}

          <PictureInput inputRef={fileInputRef} onPick={addPictures} say={announce} />
          <input
            ref={docInputRef}
            type="file"
            accept={FILE_ACCEPT}
            className="hidden"
            data-testid="file-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) attachmentM.uploadFile.mutate({ noteId: note.id, file });
              e.target.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void addPictures(e.target.files);
              e.target.value = '';
            }}
          />

          {/* Mobile bottom sheets (triggers all live under md:hidden). */}
          <BottomSheet
            open={sheet === 'add'}
            onOpenChange={(o) => !o && setSheet(null)}
            label={t('addToNote')}
          >
            <SheetItem
              svg={photoCameraSvg}
              label={t('takePhoto')}
              onClick={() => {
                setSheet(null);
                cameraInputRef.current?.click();
              }}
            />
            <SheetItem
              svg={imageSvg}
              label={t('notes:addImage')}
              onClick={() => {
                setSheet(null);
                fileInputRef.current?.click();
              }}
            />
            <SheetItem
              svg={attachFileSvg}
              label={t('attachFile')}
              onClick={() => {
                setSheet(null);
                docInputRef.current?.click();
              }}
            />
            {canRecord && (
              <SheetItem
                svg={micSvg}
                label={t('recordAudio')}
                onClick={() => {
                  setSheet(null);
                  void recorder.start();
                }}
              />
            )}
            <SheetItem
              svg={brushSvg}
              label={t('drawing:drawing')}
              onClick={() => {
                setSheet(null);
                addDrawing();
              }}
            />
            {!isList && (
              <SheetItem
                svg={checkboxSvg}
                label={t('checkboxes')}
                onClick={() => {
                  setSheet(null);
                  convert({ to: 'list' });
                }}
              />
            )}
            {extras && canEdit && !isList && (
              <SheetItem
                svg={checkboxSvg}
                label={t('addCheckboxes')}
                onClick={() => {
                  setSheet(null);
                  addCheckboxes();
                }}
              />
            )}
            {extras && canEdit && isList && !listBody && (
              <SheetItem
                svg={formatSvg}
                label={t('addText')}
                onClick={() => {
                  setSheet(null);
                  addText();
                }}
              />
            )}
          </BottomSheet>

          <BottomSheet
            open={sheet === 'palette'}
            onOpenChange={(o) => !o && setSheet(null)}
            label={t('notes:backgroundOptions')}
          >
            <div className="px-3 pb-1">
              <ColorPicker
                color={note.color}
                background={note.background}
                onColor={(color) => m.patchState.mutate({ id: note.id, patch: { color } })}
                onBackground={(background) =>
                  m.patchState.mutate({ id: note.id, patch: { background } })
                }
              />
            </div>
          </BottomSheet>

          <BottomSheet
            open={sheet === 'reminder'}
            onOpenChange={(o) => !o && setSheet(null)}
            label={t('reminders:addReminder')}
          >
            <NoteReminderPicker note={note} onDone={() => setSheet(null)} />
          </BottomSheet>

          <BottomSheet
            open={sheet === 'labels'}
            onOpenChange={(o) => !o && setSheet(null)}
            label={note.labelIds.length > 0 ? t('labels:changeLabels') : t('labels:addLabel')}
          >
            <NoteLabelPicker note={note} onAdded={tipAboutHash} say={announce} />
          </BottomSheet>

          <BottomSheet
            open={sheet === 'more'}
            onOpenChange={(o) => !o && setSheet(null)}
            label={t('notes:more')}
          >
            <div className="border-(--outline-variant) border-b px-6 pt-1 pb-3 text-on-surface-variant text-sm">
              {viewOnly && <div>{t('sharing:viewOnly')}</div>}
              <div>{t('edited', { time: formatEdited(note.updatedAt, lang) })}</div>
              <BodyCounts words={words} chars={counted.length} lang={lang} />
            </div>
            <SheetItem
              svg={deleteSvg}
              label={isMine ? t('notes:deleteNote') : t('notes:removeMyself')}
              onClick={() => {
                setSheet(null);
                deleteNote();
              }}
            />
            <SheetItem
              svg={contentCopySvg}
              label={note.isTemplate ? t('notes:useTemplate') : t('notes:makeACopy')}
              onClick={() => {
                setSheet(null);
                saveTyping();
                if (note.isTemplate) noteFromTemplate(note.id);
                else void board.copy([note]);
              }}
            />
            <SheetItem
              svg={noteStackSvg}
              label={note.isTemplate ? t('notes:removeFromTemplates') : t('notes:saveAsTemplate')}
              onClick={() => {
                setSheet(null);
                toggleTemplate();
              }}
            />
            {'share' in navigator && (
              <SheetItem
                svg={shareSvg}
                label={t('send')}
                onClick={() => {
                  setSheet(null);
                  shareNote();
                }}
              />
            )}
            <SheetItem
              svg={personAddSvg}
              label={t('sharing:collaborator')}
              onClick={() => {
                setSheet(null);
                if (sharing.off) sharing.explain();
                else setShowShare(true);
              }}
            />
            <SheetItem
              svg={labelSvg}
              label={note.labelIds.length > 0 ? t('labels:changeLabels') : t('labels:addLabel')}
              onClick={() => setSheet('labels')}
            />
            <SheetItem
              svg={searchSvg}
              label={t('findInNote')}
              onClick={() => {
                setSheet(null);
                openFind();
              }}
            />
            <SheetItem
              svg={note.locked ? lockOpenSvg : lockSvg}
              label={note.locked ? t('notes:removeProtection') : t('notes:protectNote')}
              onClick={() => {
                setSheet(null);
                toggleProtection();
              }}
            />
            {canGrabImageText && (
              <SheetItem
                svg={documentScannerSvg}
                label={t('grabImageText')}
                onClick={() => {
                  setSheet(null);
                  void grabImageText();
                }}
              />
            )}
            <SheetItem
              svg={historySvg}
              label={t('versionHistory')}
              onClick={() => {
                setSheet(null);
                setShowVersions(true);
              }}
            />
            {aiOffered && longEnough && !isList && (
              <SheetItem
                svg={autoAwesomeSvg}
                label={t('ai:summarize')}
                onClick={() => {
                  setSheet(null);
                  openAi('summarize');
                }}
              />
            )}
            {aiOffered && longEnough && (
              <SheetItem
                svg={autoAwesomeSvg}
                label={t('ai:suggestTitle')}
                onClick={() => {
                  setSheet(null);
                  openAi('title');
                }}
              />
            )}
            <SheetItem
              svg={downloadSvg}
              label={t('downloadMarkdown')}
              onClick={() => {
                setSheet(null);
                saveTyping();
                downloadNoteMarkdown(currentNote());
              }}
            />
            <SheetItem
              svg={printSvg}
              label={t('print')}
              onClick={() => {
                setSheet(null);
                saveTyping();
                printNote(currentNote());
              }}
            />
            {isList && canEdit && (
              <SheetItem
                svg={checkboxSvg}
                label={t('hideCheckboxes')}
                onClick={() => {
                  setSheet(null);
                  hideCheckboxes.request();
                }}
              />
            )}
            {isList && canEdit && note.items.some((i) => i.checked) && (
              <>
                <SheetItem
                  svg={checkboxBlankSvg}
                  label={t('uncheckAllItems')}
                  onClick={() => {
                    setSheet(null);
                    checklistRef.current?.uncheckAll();
                  }}
                />
                <SheetItem
                  svg={deleteSweepSvg}
                  label={t('deleteCheckedItems')}
                  onClick={() => {
                    setSheet(null);
                    checklistRef.current?.deleteChecked();
                  }}
                />
              </>
            )}
          </BottomSheet>

          {hideCheckboxes.dialog}
          {aiAction && (
            <AiReviewDialog
              noteId={note.id}
              action={aiAction}
              host={ai.hosts.join(', ')}
              before={() => noteWritesSettled(note.id)}
              onApply={aiAction === 'title' ? applyAiTitle : applyAiSummary}
              onClose={() => setAiAction(null)}
            />
          )}
          <ConfirmDialog
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            text={t('trash:confirmDeleteForever', { count: 1 })}
            confirmLabel={t('common:delete')}
            onConfirm={() => {
              onClose();
              m.deleteForever([note.id]);
            }}
          />
          {askDelete && (
            <DeleteNotesDialog notes={[note]} onOpenChange={setAskDelete} onAccept={saveAndClose} />
          )}
          {showVersions && (
            <VersionHistoryDialog
              note={note}
              open={showVersions}
              onOpenChange={setShowVersions}
              canRestore={canEdit}
            />
          )}
          {onPeople ? (
            <NoteShareBox
              ref={shareBoxRef}
              note={note}
              onDone={closeShare}
              onLeave={flushAndClose}
            />
          ) : (
            showShare && (
              <NoteShareDialog note={note} open onOpenChange={setShowShare} onLeft={onClose} />
            )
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
                    aria-label={t('linkNote')}
                    className="rounded-lg border border-(--outline-variant) bg-surface shadow-(--elevation-3)"
                  >
                    <NotePicker
                      excludeId={note.id}
                      onPick={(target) => {
                        setNotePicker(false);
                        pickNoteLink(editor, target, t('untitled'));
                      }}
                    />
                  </Popover.Popup>
                </PanelUnderButton>
              </Popover.Portal>
            </Popover.Root>
          )}
          {!trashed && !offlineLocked && (
            <CaretHelp
              editor={showBody ? editor : null}
              list={checklistRef}
              links={links}
              canEdit={canEdit}
              onLabel={putLabel}
              onCreateLabel={createLabel}
              onOpenNote={openNote}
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
                    aria-label={t('labels:labelNote')}
                    className={labelPickerPopupClass}
                  >
                    <NoteLabelPicker note={note} onAdded={tipAboutHash} say={announce} />
                  </Popover.Popup>
                </PanelUnderButton>
              </Popover.Portal>
            </Popover.Root>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
