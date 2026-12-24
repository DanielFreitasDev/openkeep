import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import lockSvg from '@material-symbols/svg-700/outlined/lock.svg?raw';
import lockOpenSvg from '@material-symbols/svg-700/outlined/lock_open.svg?raw';
import { type FullNote, parseNoteLinkHref } from '@openkeep/shared';
import { useNavigate } from '@tanstack/react-router';
import { memo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import addAlertSvg from '../../assets/icons/add-alert.svg?raw';
import archiveSvg from '../../assets/icons/archive.svg?raw';
import archiveFilledSvg from '../../assets/icons/archive-filled.svg?raw';
import checkCircleSvg from '../../assets/icons/check-circle.svg?raw';
import deleteForeverSvg from '../../assets/icons/delete-forever.svg?raw';
import imageSvg from '../../assets/icons/image.svg?raw';
import imageFilledSvg from '../../assets/icons/image-filled.svg?raw';
import moreSvg from '../../assets/icons/more-vert.svg?raw';
import paletteFilledSvg from '../../assets/icons/palette-filled.svg?raw';
import personAddSvg from '../../assets/icons/person-add.svg?raw';
import restoreSvg from '../../assets/icons/restore-from-trash.svg?raw';
import unarchiveSvg from '../../assets/icons/unarchive.svg?raw';
import { useAttachmentMutations } from '../../hooks/use-attachment-mutations.js';
import { useBoardActions } from '../../hooks/use-board-actions.js';
import { useCardLinks } from '../../hooks/use-card-links.js';
import { useNoteFromTemplate } from '../../hooks/use-create-note.js';
import { useExtras } from '../../hooks/use-extras.js';
import { useFileDrop } from '../../hooks/use-file-drop.js';
import { useCopyToGoogleDocs, useGoogleIntegration } from '../../hooks/use-google.js';
import { useHideCheckboxes } from '../../hooks/use-hide-checkboxes.js';
import { useNoteLinkPreviews } from '../../hooks/use-link-previews.js';
import { useNoteMutations } from '../../hooks/use-note-mutations.js';
import { useNotePeople } from '../../hooks/use-note-people.js';
import { useOfflineLocked } from '../../hooks/use-online.js';
import { usePrintNote } from '../../hooks/use-print-note.js';
import { useProtectionMutations, useRevealed } from '../../hooks/use-protection.js';
import { useSearchedThing } from '../../hooks/use-searched-thing.js';
import { CARD_LIMITS, type CardLayout, cardTitleHtml } from '../../lib/card-html.js';
import { formatEdited } from '../../lib/dates.js';
import { downloadNoteMarkdown } from '../../lib/download-markdown.js';
import { newPageAddress } from '../../lib/drawing-pages.js';
import { setEditorOrigin } from '../../lib/editor-origin.js';
import { isPhoneLayout } from '../../lib/layout.js';
import { focusNoteCard, noteCardRects } from '../../lib/note-focus.js';
import { noteKey } from '../../lib/note-keys.js';
import { canEditContent } from '../../lib/note-permissions.js';
import {
  isLinksOnly,
  isPictureOnly,
  isWordless,
  selectImageStack,
} from '../../lib/note-selectors.js';
import { useSelectionStore } from '../../stores/selection.js';
import { useUiStore } from '../../stores/ui.js';
import type { Direction } from '../grid/focus.js';
import { nextInDirection } from '../grid/focus.js';
import { Icon } from '../Icon.js';
import { cardButtonClass, IconButton, LockedIconButton } from '../IconButton.js';
import { NoteLabelChips } from '../labels/LabelChips.js';
import { labelPickerPopupClass, NoteLabelPicker } from '../labels/LabelPicker.js';
import { keepMenuItemClass, keepMenuLastItemClass, keepMenuPopupClass } from '../menu-styles.js';
import { ChipRow } from './ChipRow.js';
import { CollaboratorButton } from './CollaboratorButton.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { DropCover } from './DropCover.js';
import { CardLinkPreviews } from './LinkPreviews.js';
import { NoteBackgroundArt } from './NoteBackground.js';
import { NoteBody } from './NoteBody.js';
import { NoteFileChips } from './NoteFileChips.js';
import { NoteImages } from './NoteImages.js';
import { LockedPaletteButton, PalettePopover } from './PalettePopover.js';
import { PeopleDiscs } from './PeopleDiscs.js';
import { PictureInput } from './PictureInput.js';
import { pinGlyph } from './pin-glyph.js';
import { RecordingMark, recordingsOf } from './Recordings.js';
import { NoteReminderChip } from './ReminderChip.js';
import { NoteReminderPicker } from './ReminderPicker.js';
import { useHighlightedHtml } from './SearchHighlight.js';
import { NoteShareDialog } from './ShareDialog.js';
import { isPendingShare, SharedFromBand } from './SharedFromBand.js';
import { VersionHistoryDialog } from './VersionHistoryDialog.js';

/** Arrow keys steer the roving tab stop; j/k (global) stay reading order. */
const ARROWS: Record<string, Direction | undefined> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

/** The reminder picker inside an uncontrolled popover: closes via a hidden Close. */
function ReminderPickerPop({ note }: { note: FullNote }) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <Popover.Close ref={closeRef} className="hidden" />
      <NoteReminderPicker note={note} onDone={() => closeRef.current?.click()} />
    </>
  );
}

/**
 * Keep's hover shadow, for the transparent box the grid wraps around each
 * card: the elevation-2 shadow of the card's border box, on a box with no
 * paper or edge of its own, painted under the card. Chrome blends a shadow's
 * rounded corners differently when the box that casts it is opaque or paints
 * after the edge, which darkened the corners by up to 15 levels. It is not
 * animated: there on the first frame of the hover, gone on the first frame
 * after (keep.google.com, three cycles, 2026-12-19); only the controls fade.
 */
export const cardShadowClass = 'rounded-lg hover:[box-shadow:var(--elevation-2)] max-md:rounded-xl';

/**
 * Memoized: the grid re-renders on every measurement and every scroll step,
 * and a card only depends on its own note. Store reads are narrowed to
 * booleans for the same reason — subscribing to the selection Set itself would
 * re-render every card whenever any one of them is ticked.
 */
export const NoteCard = memo(function NoteCard({
  note,
  layout = 'grid',
  roving = true,
}: {
  note: FullNote;
  /** The list view's wide cards show more of the note than the grid's. */
  layout?: CardLayout;
  /** False on every card but the grid's single tab stop (see NotesGrid). */
  roving?: boolean;
}) {
  const { t, i18n } = useTranslation('notes');
  const navigate = useNavigate();
  const m = useNoteMutations();
  const board = useBoardActions();
  const noteFromTemplate = useNoteFromTemplate();
  const attachmentM = useAttachmentMutations();
  const printNote = usePrintNote();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toggleSelect = useSelectionStore((s) => s.toggle);
  const isSelected = useSelectionStore((s) => s.selected.has(note.id));
  // Keep tells a trashed, an archived and a pinned note's mark apart
  // ("Selecionar nota na lixeira", "Selecionar nota arquivada", "Select pinned note").
  const selectLabel =
    note.trashedAt !== null
      ? t(isSelected ? 'deselectTrashedNote' : 'selectTrashedNote')
      : note.archived
        ? t(isSelected ? 'deselectArchivedNote' : 'selectArchivedNote')
        : note.pinned
          ? t(isSelected ? 'deselectPinnedNote' : 'selectPinnedNote')
          : t(isSelected ? 'deselectNote' : 'selectNote');
  const selectionActive = useSelectionStore((s) => s.selected.size > 0);
  const setFocusedNoteId = useUiStore((s) => s.setFocusedNoteId);
  const setUnlockPrompt = useUiStore((s) => s.setUnlockPrompt);
  const setPendingSharePrompt = useUiStore((s) => s.setPendingSharePrompt);
  const revealed = useRevealed();
  const protection = useProtectionMutations();
  const isOpenInEditor = useUiStore((s) => s.openEditorNoteId === note.id);
  const extras = useExtras();
  /** Keep's offline card: every control dimmed and inert; a click still opens the note. */
  const offlineLocked = useOfflineLocked();
  const google = useGoogleIntegration();
  const copyToGoogleDocs = useCopyToGoogleDocs();
  const thing = useSearchedThing();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showLabelPicker, setShowLabelPicker] = useState(false);
  /** Keep opens "Add label" where the More menu was: hung from the same button. */
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [showVersions, setShowVersions] = useState(false);

  const trashed = note.trashedAt !== null;
  /**
   * Protected and still behind the curtain. The card has nothing to draw —
   * the server sent no title, no body, no images — so it draws the lock, and
   * every action that would need the content is off the toolbar. Pin, colour
   * and drag stay: they are about the card, not about what it says.
   */
  const hidden = note.locked && !revealed;
  const pendingShare = isPendingShare(note);
  const others = useNotePeople(note);
  const pendingShareLabel =
    pendingShare && note.pendingShareAt
      ? t('sharing:sharedFromLabel', {
          email: note.collaborators.find((c) => c.role === 'owner')?.email ?? '',
          time: formatEdited(note.pendingShareAt, i18n.language),
        })
      : '';
  /** Shared content only; pin, color, labels and reminder stay mine. */
  const canEdit = canEditContent(note) && !hidden;

  /**
   * Long-press (touch) toggles selection in the phone layout — the Keep-app
   * gesture; its cards carry no hover toolbar or checkbox. In Keep web's own
   * layout a long press opens the note, like a tap (keep.google.com under
   * touch emulation, 1280 and 1440px). Any real movement cancels (scroll and
   * drag win), and the click the browser fires after the press is swallowed
   * by timestamp so it cannot also open the note.
   */
  const longPress = useRef({ timer: 0, firedAt: 0, x: 0, y: 0 });
  const cancelLongPress = () => window.clearTimeout(longPress.current.timer);
  const armLongPress = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch' || !isPhoneLayout()) return;
    longPress.current.x = e.clientX;
    longPress.current.y = e.clientY;
    window.clearTimeout(longPress.current.timer);
    longPress.current.timer = window.setTimeout(() => {
      longPress.current.firedAt = Date.now();
      navigator.vibrate?.(10);
      toggleSelect(note.id);
    }, 450);
  };
  const trackLongPress = (e: React.PointerEvent) => {
    if (
      Math.abs(e.clientX - longPress.current.x) > 10 ||
      Math.abs(e.clientY - longPress.current.y) > 10
    )
      cancelLongPress();
  };
  const justLongPressed = () => Date.now() - longPress.current.firedAt < 700;

  const openNote = (id: string) =>
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, note: id }),
      // Opening a note is not a page change: keep the grid where the user left it.
      resetScroll: false,
    });
  const openEditor = () => {
    if (justLongPressed()) return;
    if (selectionActive) {
      toggleSelect(note.id);
      return;
    }
    // Opening a protected note IS the request to unlock it — the editor never
    // opens on an empty shell the user then has to work out how to fill.
    if (hidden) {
      setUnlockPrompt(note.id);
      return;
    }
    // A note just shared with me asks Keep's safety question first.
    if (pendingShare) {
      setPendingSharePrompt(note.id);
      return;
    }
    showInEditor();
  };

  const showInEditor = () => {
    // The editor morphs open from this card's rect (the masonry wrapper owns
    // the real footprint, the card root is its only child).
    const source = rootRef.current?.closest('[data-note-id]') ?? rootRef.current;
    if (source) setEditorOrigin(note.id, source.getBoundingClientRect());
    openNote(note.id);
  };

  // Pictures let go of over a card go into its note, which opens (Keep).
  const takesFiles = useFileDrop({
    element: rootRef,
    layer: 'board',
    enabled: canEdit && !trashed && !pendingShare && !offlineLocked,
    onFiles: (files) => {
      void attachmentM.addPictures(note.id, files);
      showInEditor();
    },
  });

  const isDefaultColor = note.color === 'default';
  const hasChecked = note.items.some((i) => i.checked);
  const hideCheckboxes = useHideCheckboxes(
    () => hasChecked,
    ({ deleteChecked }) => {
      if (deleteChecked) m.deleteChecked.mutate(note.id);
      m.convert.mutate({ id: note.id, to: 'text' });
    },
  );
  const toggleCheckboxes = ({ byKey = false } = {}) => {
    if (note.type === 'list') hideCheckboxes.request({ byKey });
    else m.convert.mutate({ id: note.id, to: 'list' });
  };
  const wordless = isWordless(note);
  /** Keep's card says so unless a label is there to tell the note by. */
  const isEmpty = wordless && note.attachments.length === 0 && note.labelIds.length === 0;
  const pictureOnly = isPictureOnly(note);
  const previews = useNoteLinkPreviews(note);
  const linksOnly = isLinksOnly(note, previews);
  /** Nothing but pictures or previews: the toolbar slides over their foot. */
  const slidingToolbar = pictureOnly || linksOnly;
  const hasChips = note.reminder !== null || note.labelIds.length > 0 || others.length > 0;
  const pinSvg = pinGlyph(note.pinned, selectImageStack(note.attachments).length > 0);

  const links = useCardLinks(note);
  const titleHtml = useHighlightedHtml(cardTitleHtml(note.title, CARD_LIMITS[layout].title, links));
  /**
   * The words' own links (Keep's cards): an address opens its site in another
   * tab, a `#label` leads to the label here, and another note opens here too.
   * None of them does while notes are being picked.
   */
  const followLink = (e: React.MouseEvent) => {
    const link = (e.target as Element).closest<HTMLAnchorElement>('a.card-link');
    if (!link) return;
    const { label } = link.dataset;
    const noteId = parseNoteLinkHref(link.getAttribute('href') ?? '');
    if (selectionActive || justLongPressed()) e.preventDefault();
    else if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    else if (label !== undefined) {
      e.preventDefault();
      void navigate({ to: '/label/$', params: { _splat: links.labelPath(label) } });
    } else if (noteId) {
      e.preventDefault();
      openNote(noteId);
    }
  };

  return (
    <div
      ref={rootRef}
      data-selected={isSelected || undefined}
      data-editor-open={isOpenInEditor || undefined}
      data-note-color={note.color}
      // The hover shadow is not drawn here but by the grid's wrapper around
      // the card (NotesGrid), as Keep draws it: see `cardShadowClass`.
      className={`group/card group relative flex flex-col rounded-lg border ${pendingShare ? 'min-h-[180px]' : ''} transition-[background,border,opacity,transform] duration-[218ms] ease-[ease] max-md:select-none max-md:rounded-xl ${
        // Keep marks a selected card with a 2px dark edge inside its own box:
        // the border turns dark and an outline doubles it from within.
        isSelected ? 'outline-1 outline-(--on-surface) -outline-offset-2' : ''
      }`}
      style={{
        background: `var(--note-${note.color})`,
        borderColor: isSelected
          ? 'var(--on-surface)'
          : isDefaultColor
            ? 'var(--outline)'
            : 'transparent',
      }}
    >
      {/*
        The card is no single control (Keep): its open action is the control
        stretched over the whole card, first in the Tab order like Keep's
        focusable card, and the select mark, the pin, the item boxes, the
        chips and the toolbar are sibling controls painted over it, so no
        control sits inside another (axe nested-interactive). Tab order is
        Keep's: the card, select, pin, boxes, the completed toggle, toolbar.
      */}
      {/* biome-ignore lint/a11y/useSemanticElements: a <button> here would stop Firefox from starting the card's drag (it never drags from a form control) */}
      <div
        role="button"
        data-card-open=""
        tabIndex={roving ? 0 : -1}
        aria-label={hidden ? t('protectedNote') : note.title || t('openNote')}
        aria-describedby={pendingShareLabel ? `shared-from-${note.id}` : undefined}
        onClick={openEditor}
        // Tab into the grid adopts the tab stop; a mouse click does not.
        onFocus={(e) => {
          if (e.target.matches(':focus-visible')) setFocusedNoteId(note.id);
        }}
        onKeyDown={(e) => {
          const key = noteKey(e);
          if (key === 'toolbar') {
            e.preventDefault();
            toolbarRef.current?.querySelector<HTMLElement>('button')?.focus();
            return;
          }
          if (key === 'list') {
            e.preventDefault();
            if (canEdit && !offlineLocked) toggleCheckboxes({ byKey: true });
            return;
          }
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (!e.repeat) openEditor();
            return;
          }
          const dir = extras ? ARROWS[e.key] : undefined;
          if (dir) {
            e.preventDefault();
            const next = nextInDirection(noteCardRects(), note.id, dir);
            if (next) {
              setFocusedNoteId(next);
              focusNoteCard(next);
            }
          }
        }}
        onPointerDown={armLongPress}
        onPointerMove={trackLongPress}
        onPointerUp={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onContextMenu={(e) => {
          if (justLongPressed()) e.preventDefault();
        }}
        // The card's whole box, border included (Keep focuses the card
        // itself). Keep draws no ring around a focused card, in either
        // theme, after a keyboard or a pointer: the card shows its select
        // mark, pin and toolbar instead, as on a hover but without the
        // shadow (keep.google.com, 2026-12-19). The phone layout hides those
        // controls, so there the keyboard focus keeps a ring. Painted over
        // the static text, under the controls, which are raised over it.
        className="absolute -inset-px cursor-default rounded-[inherit] outline-none max-md:focus-visible:ring-2 max-md:focus-visible:ring-(--primary)"
      />

      <DropCover shown={takesFiles} color={note.color} />
      <NoteBackgroundArt background={note.background} />
      <SharedFromBand note={note} />
      {pendingShareLabel && (
        <span id={`shared-from-${note.id}`} className="sr-only">
          {pendingShareLabel}
        </span>
      )}

      {/* Lets the pointer through to the open control; its controls take it back. */}
      {/* Keep's card gives its content and chips 60px at least, together, over
          the toolbar's row (a one-item list, a one-line note: 104px in all,
          2026-12-19). The block grows, so a shared card's 180px puts the
          toolbar at its foot. */}
      <div
        className={`pointer-events-none relative flex grow flex-col rounded-t-lg max-md:rounded-t-xl ${
          slidingToolbar
            ? ''
            : note.type === 'list'
              ? 'min-h-[60px]'
              : 'min-h-[56px] md:min-h-[60px]'
        }`}
      >
        {/* Trashed cards are selected too, as in Keep's Trash ("Selecionar nota na lixeira"). */}
        {
          // Keep's select mark: a 20px disc 7px outside the card's outer corner
          // (8px from the padding box this is positioned in), the 24px
          // check-circle glyph filling it, shown on hover and while the card
          // holds the focus. The disc wears the note's colour, and turns
          // #6f6f6f once the note is selected (so the check reads grey). A
          // menu or picker opened from the card keeps the mark, the pin (a
          // step stronger, at 71%) and the toolbar showing, without the hover
          // shadow (Keep, measured with the More menu open). Keep hides all
          // three on a touch screen too, until the card is focused.
          // Offline (Keep) the mark cannot be clicked and shows at 25% on every
          // card, full strength over the hovered or focused one; `x` still selects.
          <button
            type="button"
            aria-label={selectLabel}
            data-tooltip={selectLabel}
            aria-disabled={offlineLocked || undefined}
            tabIndex={offlineLocked ? -1 : undefined}
            style={{
              backgroundColor: isSelected
                ? 'var(--k-select-mark-selected)'
                : `var(--note-${note.color})`,
            }}
            className={`pointer-events-auto absolute -top-[8px] -left-[8px] z-20 flex h-5 w-5 items-center justify-center overflow-hidden rounded-full text-(--k-glyph) outline-none transition-[opacity,background-color] duration-[218ms] ease-linear max-md:hidden ${
              offlineLocked ? 'cursor-not-allowed' : ''
            } ${
              isSelected || selectionActive
                ? 'opacity-100'
                : offlineLocked
                  ? 'opacity-25 group-focus-within/card:opacity-100 group-hover:opacity-100'
                  : 'opacity-0 group-focus-within/card:opacity-100 group-hover:opacity-100 group-has-[[data-popup-open]]/card:opacity-100'
            }`}
            onClick={offlineLocked ? undefined : () => toggleSelect(note.id)}
          >
            <Icon svg={checkCircleSvg} size={24} className="flex-none" />
          </button>
        }

        {!trashed && (
          // The pin sits 6px down and 8px in, inside Keep's top toolbar, which
          // fades to 54% on hover (so the glyph reads at 38%).
          <div
            className={`pointer-events-auto absolute top-[5px] right-[7px] z-10 transition-opacity duration-[218ms] ease-in focus-within:opacity-100 max-md:hidden ${
              // A selected card keeps its pin in view, a shade stronger than on hover.
              isSelected
                ? 'opacity-71'
                : 'opacity-0 group-focus-within/card:opacity-54 group-hover:opacity-54 group-has-[[data-popup-open]]/card:opacity-71'
            }`}
          >
            {offlineLocked ? (
              <LockedIconButton
                svg={pinSvg}
                label={note.pinned ? t('unpinNote') : t('pinNote')}
                iconSize={24}
              />
            ) : (
              <IconButton
                svg={pinSvg}
                label={note.pinned ? t('unpinNote') : t('pinNote')}
                size={34}
                iconSize={24}
                bare
                className={cardButtonClass}
                onClick={() => board.togglePin([note])}
              />
            )}
          </div>
        )}

        {/*
          The content lets the pointer through to the open control under it;
          only its own controls (item boxes, the completed toggle)
          take the pointer back.
        */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: hears the clicks of the links in the words */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: Enter on a link is a click */}
        <div className="pointer-events-none" onClick={followLink}>
          {hidden ? (
            // No blur, no scramble: there is nothing here to obscure. The card
            // says what it is and how to open it, which is also the honest
            // picture — the server never sent this tab the note's words.
            <div
              aria-hidden="true"
              className="flex items-center gap-2.5 px-4 py-5 text-on-surface-variant"
            >
              <Icon svg={lockSvg} size={20} />
              <span className="text-[1rem]">{t('protectedNote')}</span>
            </div>
          ) : (
            <>
              {/* Revealed, but still protected — say so, or the reveal ending
                  later looks like the note disappeared. */}
              {note.locked && (
                <div className="flex items-center gap-1.5 px-4 pt-2.5 text-on-surface-variant text-xs">
                  <Icon svg={lockSvg} size={14} />
                  <span>{t('protectedNote')}</span>
                </div>
              )}
              <NoteImages note={note} alone={pictureOnly} />
              {note.title && (
                // The open control already says the title; reading it twice
                // is noise, unless a link in it needs to be reached.
                <div
                  aria-hidden={!titleHtml.includes('<a ') || undefined}
                  className="min-h-[38px] whitespace-pre-wrap break-words px-4 pt-4 font-display text-[20px] text-on-surface leading-[25px] tracking-[0.285714px] max-md:text-[1rem] max-md:leading-6"
                  // biome-ignore lint/security/noDangerouslySetInnerHtml: the title's text, escaped by cardTitleHtml
                  dangerouslySetInnerHTML={{ __html: titleHtml }}
                />
              )}
              {isEmpty && (
                <div className="absolute top-0 left-0 px-[15px] pt-[30px] font-display text-[22px] text-on-surface-variant leading-7">
                  {t('emptyNote')}
                </div>
              )}
              {/* Body text and lists sit 12px under the card's top edge, with
                  a title or without (Keep 2026-12-19: an untitled text note's
                  first line box starts 12px in; a list's first item runs at
                  19.5px). With no words the 24px stay, between a picture and
                  its chips. */}
              {!slidingToolbar && (
                <div className="px-4 py-3">
                  {!wordless && (
                    <NoteBody
                      note={note}
                      layout={layout}
                      links={links}
                      offlineLocked={offlineLocked}
                      onToggleItem={(itemId, checked) =>
                        m.patchItem.mutate({ noteId: note.id, itemId, patch: { checked } })
                      }
                      onCollapse={(completedCollapsed) =>
                        m.patchState.mutate({ id: note.id, patch: { completedCollapsed } })
                      }
                    />
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* The gaps between chips let the pointer through to the open control;
            the chips themselves take it back. A shared note still waiting
            under its band shows its owner here. */}
        <div className="[&_[data-tooltip]]:pointer-events-auto [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
          {hasChips && (
            <ChipRow>
              <NoteReminderChip note={note} />
              <NoteLabelChips note={note} onCard />
              <PeopleDiscs
                people={others}
                onCard
                onOpen={
                  trashed || offlineLocked || pendingShare ? undefined : () => setShowShare(true)
                }
              />
            </ChipRow>
          )}
          {!hidden && recordingsOf(note).length > 0 && <RecordingMark layout={layout} />}
          <NoteFileChips note={note} />
        </div>
        {linksOnly && (
          <CardLinkPreviews
            previews={previews}
            alone
            className={`rounded-b-[7px] max-md:rounded-b-[11px] ${
              note.title || hasChips ? '' : 'rounded-t-[7px] max-md:rounded-t-[11px]'
            }`}
          />
        )}
      </div>

      {/* Painted over the open control: the gaps between the buttons still
          open the note, as anywhere else on the card. */}
      {/* Over a shared card's band, Keep raises its toolbar above the wash
          and draws its glyphs white, the palette, picture and archive ones
          filled (2026-12-19). */}
      {/* On a card that is only pictures or previews it takes no row: it is a
          40px strip over their foot, the same whatever the note's colour
          (CARD-13, CARD-17). */}
      <div
        ref={toolbarRef}
        className={`pointer-events-none ${
          slidingToolbar
            ? 'absolute inset-x-0 bottom-0 h-10 rounded-b-[7px] [background:var(--k-picture-strip)]'
            : 'relative my-1 min-h-[34px]'
        } flex flex-wrap opacity-0 [&_button]:pointer-events-auto transition-opacity duration-[218ms] ease-in group-focus-within/card:opacity-100 group-hover:opacity-100 group-has-[[data-popup-open]]/card:opacity-100 max-md:hidden ${
          pendingShare ? 'z-[6] [--k-glyph:#fff]' : ''
        }`}
      >
        {offlineLocked ? (
          <OfflineCardToolbar note={note} hidden={hidden} />
        ) : trashed ? (
          <>
            <IconButton
              svg={deleteForeverSvg}
              label={t('trash:deleteForever')}
              size={34}
              iconSize={18}
              bare
              className={`${cardButtonClass} mx-[3px]`}
              onClick={() => setConfirmDelete(true)}
            />
            <IconButton
              svg={restoreSvg}
              label={t('trash:restore')}
              size={34}
              iconSize={18}
              bare
              className={`${cardButtonClass} mx-[3px]`}
              onClick={() => board.restore([note])}
            />
          </>
        ) : (
          <>
            {/* Keep's order: background, remind, collaborator, image, archive, more. */}
            <PalettePopover
              triggerSvg={pendingShare ? paletteFilledSvg : undefined}
              color={note.color}
              background={note.background}
              onColor={(color) => m.patchState.mutate({ id: note.id, patch: { color } })}
              onBackground={(background) =>
                m.patchState.mutate({ id: note.id, patch: { background } })
              }
              triggerClassName={`${cardButtonClass} mx-[3px]`}
              triggerStyle={{ width: 34, height: 34 }}
            />

            {hidden ? (
              // A locked card keeps what is about the card — its colour and
              // which pile it sits in — plus the way back in.
              <IconButton
                svg={lockOpenSvg}
                label={t('unlockNote')}
                size={34}
                iconSize={18}
                bare
                className={`${cardButtonClass} mx-[3px]`}
                onClick={() => setUnlockPrompt(note.id)}
              />
            ) : (
              <>
                <Popover.Root>
                  <Popover.Trigger
                    aria-label={t('reminders:addReminder')}
                    data-tooltip={t('reminders:addReminder')}
                    className={`${cardButtonClass} mx-[3px]`}
                    style={{ width: 34, height: 34 }}
                  >
                    <Icon svg={addAlertSvg} size={18} />
                  </Popover.Trigger>
                  <Popover.Portal>
                    <Popover.Positioner className="z-50" sideOffset={0} align="start">
                      <Popover.Popup className="outline-none">
                        <ReminderPickerPop note={note} />
                      </Popover.Popup>
                    </Popover.Positioner>
                  </Popover.Portal>
                </Popover.Root>

                <CollaboratorButton gap="mx-[3px]" onOpen={() => setShowShare(true)} />

                <IconButton
                  svg={pendingShare ? imageFilledSvg : imageSvg}
                  label={t('addImage')}
                  size={34}
                  iconSize={18}
                  bare
                  className={`${cardButtonClass} mx-[3px]`}
                  disabled={!canEdit}
                  onClick={() => fileInputRef.current?.click()}
                />
                <PictureInput
                  inputRef={fileInputRef}
                  onPick={(files) => attachmentM.addPictures(note.id, files)}
                />
              </>
            )}

            <IconButton
              svg={note.archived ? unarchiveSvg : pendingShare ? archiveFilledSvg : archiveSvg}
              label={note.archived ? t('unarchiveNote') : t('archiveNote')}
              size={34}
              iconSize={18}
              bare
              className={`${cardButtonClass} mx-[3px]`}
              onClick={() => (note.archived ? board.unarchive([note]) : board.archive([note]))}
            />

            {!hidden && (
              <Menu.Root modal={false}>
                <Menu.Trigger
                  ref={moreRef}
                  aria-label={t('more')}
                  data-tooltip={t('more')}
                  className={cardButtonClass}
                  style={{ width: 34, height: 34 }}
                >
                  <Icon svg={moreSvg} size={18} />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Positioner className="z-50" sideOffset={0} align="start">
                    <Menu.Popup className={keepMenuPopupClass}>
                      <Menu.Item
                        className={keepMenuItemClass}
                        onClick={() => setShowLabelPicker(true)}
                      >
                        {note.labelIds.length > 0 ? t('labels:changeLabels') : t('labels:addLabel')}
                      </Menu.Item>
                      {canEdit && (
                        <Menu.Item
                          className={keepMenuItemClass}
                          onClick={() =>
                            void navigate({
                              to: '.',
                              search: (old: Record<string, unknown>) => ({
                                ...old,
                                note: note.id,
                                ...newPageAddress(),
                              }),
                              resetScroll: false,
                            })
                          }
                        >
                          {t('editor:addDrawing')}
                        </Menu.Item>
                      )}
                      {note.isTemplate ? (
                        <Menu.Item
                          className={keepMenuItemClass}
                          onClick={() => noteFromTemplate(note.id)}
                        >
                          {t('useTemplate')}
                        </Menu.Item>
                      ) : (
                        <Menu.Item
                          className={keepMenuItemClass}
                          onClick={() => void board.copy([note])}
                        >
                          {t('makeACopy')}
                        </Menu.Item>
                      )}
                      {canEdit && note.type === 'list' && hasChecked && (
                        <>
                          <Menu.Item
                            className={keepMenuItemClass}
                            onClick={() => m.uncheckAll.mutate(note.id)}
                          >
                            {t('editor:uncheckAllItems')}
                          </Menu.Item>
                          <Menu.Item
                            className={keepMenuItemClass}
                            onClick={() => m.deleteChecked.mutate(note.id)}
                          >
                            {t('editor:deleteCheckedItems')}
                          </Menu.Item>
                        </>
                      )}
                      {canEdit && (
                        <Menu.Item className={keepMenuItemClass} onClick={() => toggleCheckboxes()}>
                          {note.type === 'list'
                            ? t('editor:hideCheckboxes')
                            : t('editor:showCheckboxes')}
                        </Menu.Item>
                      )}
                      {google.available && (
                        <Menu.Item
                          className={keepMenuItemClass}
                          onClick={() => void copyToGoogleDocs([note.id])}
                        >
                          {t('editor:copyToGoogleDocs')}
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
                        {t('editor:versionHistory')}
                      </Menu.Item>
                      {extras && (
                        <>
                          <Menu.Item
                            className={keepMenuItemClass}
                            onClick={() => board.toggleTemplate(note)}
                          >
                            {note.isTemplate ? t('removeFromTemplates') : t('saveAsTemplate')}
                          </Menu.Item>
                          <Menu.Item
                            className={keepMenuItemClass}
                            onClick={() =>
                              note.locked
                                ? protection.unprotect.mutate(note.id)
                                : protection.protect.mutate(note.id)
                            }
                          >
                            {note.locked ? t('removeProtection') : t('protectNote')}
                          </Menu.Item>
                          <Menu.Item
                            className={keepMenuItemClass}
                            onClick={() => downloadNoteMarkdown(note)}
                          >
                            {t('editor:downloadMarkdown')}
                          </Menu.Item>
                          <Menu.Item className={keepMenuItemClass} onClick={() => printNote(note)}>
                            {t('editor:print')}
                          </Menu.Item>
                        </>
                      )}
                      <Menu.Item
                        className={keepMenuLastItemClass}
                        onClick={() => board.remove([note])}
                      >
                        {note.role === 'owner' ? t('deleteNote') : t('removeMyself')}
                      </Menu.Item>
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            )}
          </>
        )}
      </div>

      {!linksOnly && (
        <CardLinkPreviews
          previews={previews}
          alone={false}
          className="rounded-b-[7px] max-md:rounded-b-[11px]"
        />
      )}

      {hideCheckboxes.dialog}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        text={t('trash:confirmDeleteForever', { count: 1 })}
        confirmLabel={t('common:delete')}
        onConfirm={() => m.deleteForever([note.id])}
      />

      {showShare && <NoteShareDialog note={note} open={showShare} onOpenChange={setShowShare} />}

      {showVersions && (
        <VersionHistoryDialog
          note={note}
          open={showVersions}
          onOpenChange={setShowVersions}
          canRestore={canEdit}
        />
      )}

      {showLabelPicker && (
        <Popover.Root open onOpenChange={(o) => !o && setShowLabelPicker(false)}>
          <Popover.Trigger
            className="absolute bottom-2 left-2 h-px w-px opacity-0"
            aria-hidden
            tabIndex={-1}
          />
          <Popover.Portal>
            <Popover.Positioner className="z-50" anchor={moreRef} sideOffset={0} align="start">
              <Popover.Popup className={labelPickerPopupClass}>
                <NoteLabelPicker note={note} />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  );
});

/**
 * The card's toolbar as Keep shows it offline (MATRIX OFF-05): the same
 * buttons in the same places, each dimmed to 25% and inert, the image button
 * renamed "Image uploads are not available" (keep.google.com, 2026-12-19).
 */
function OfflineCardToolbar({ note, hidden }: { note: FullNote; hidden: boolean }) {
  const { t } = useTranslation('notes');
  const gap = 'mx-[3px]';
  if (note.trashedAt !== null) {
    return (
      <>
        <LockedIconButton svg={deleteForeverSvg} label={t('trash:deleteForever')} className={gap} />
        <LockedIconButton svg={restoreSvg} label={t('trash:restore')} className={gap} />
      </>
    );
  }
  return (
    <>
      <LockedPaletteButton className={gap} />
      {hidden ? (
        <LockedIconButton svg={lockOpenSvg} label={t('unlockNote')} className={gap} />
      ) : (
        <>
          <LockedIconButton svg={addAlertSvg} label={t('reminders:addReminder')} className={gap} />
          <LockedIconButton svg={personAddSvg} label={t('sharing:collaborator')} className={gap} />
          <LockedIconButton svg={imageSvg} label={t('imageUploadsUnavailable')} className={gap} />
        </>
      )}
      <LockedIconButton
        svg={note.archived ? unarchiveSvg : archiveSvg}
        label={note.archived ? t('unarchiveNote') : t('archiveNote')}
        className={gap}
      />
      {!hidden && <LockedIconButton svg={moreSvg} label={t('more')} />}
    </>
  );
}
