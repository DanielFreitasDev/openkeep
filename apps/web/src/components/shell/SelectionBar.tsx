import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import type { FullNote, InviteRole, PatchNoteState } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import addAlertSvg from '../../assets/icons/add-alert.svg?raw';
import archiveSvg from '../../assets/icons/archive.svg?raw';
import closeSvg from '../../assets/icons/close.svg?raw';
import deleteForeverSvg from '../../assets/icons/delete-forever.svg?raw';
import moreSvg from '../../assets/icons/more-vert-24.svg?raw';
import pinSvg from '../../assets/icons/pin.svg?raw';
import pinFilledSvg from '../../assets/icons/pin-filled.svg?raw';
import restoreSvg from '../../assets/icons/restore-from-trash.svg?raw';
import unarchiveSvg from '../../assets/icons/unarchive.svg?raw';
import { useBoardActions } from '../../hooks/use-board-actions.js';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { useExtras } from '../../hooks/use-extras.js';
import { useCopyToGoogleDocs, useGoogleIntegration } from '../../hooks/use-google.js';
import { useMountTransition } from '../../hooks/use-mount-transition.js';
import { useNoteMutations } from '../../hooks/use-note-mutations.js';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { headerEdgeClass, useScrolled } from '../../hooks/use-scrolled.js';
import { useSearchedThing } from '../../hooks/use-searched-thing.js';
import { useHeaderCovered, useSelectedNotes } from '../../hooks/use-selection.js';
import { canEditContent } from '../../lib/note-permissions.js';
import { notesQuery } from '../../lib/notes-api.js';
import { announce } from '../../stores/announcer.js';
import { useSelectionStore } from '../../stores/selection.js';
import { useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';
import { headerButtonClass } from '../IconButton.js';
import { BulkLabelPicker, labelPickerPopupClass } from '../labels/LabelPicker.js';
import { keepMenuItemClass, keepMenuLastItemClass, keepMenuPopupClass } from '../menu-styles.js';
import { ConfirmDialog } from '../notes/ConfirmDialog.js';
import { PalettePopover } from '../notes/PalettePopover.js';
import { ReminderPicker } from '../notes/ReminderPicker.js';
import { ShareDialog } from '../notes/ShareDialog.js';

const barButtonClass =
  'mx-[5px] reflow:mx-0 inline-flex h-11 w-11 flex-none items-center justify-center rounded-full border border-transparent text-(--k-select-bar-icon) outline-none hover:bg-(--k-hover-strong) focus-visible:border-(--k-focus-frame)';

/** What the bar opens: its buttons end on a half pixel, which Base UI rounds and Keep does not. */
const HALF_PIXEL_UP = '-mt-[0.5px]';

function BarButton({ svg, label, onClick }: { svg: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tooltip={label}
      className={barButtonClass}
      onClick={onClick}
    >
      <Icon svg={svg} size={24} />
    </button>
  );
}

/**
 * One reminder for the whole selection, filled with the first note's as Keep
 * does; saving it overwrites all of them. With the extras its menu also takes
 * away the ones there are.
 */
function BulkReminderPicker({ picked }: { picked: FullNote[] }) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const extras = useExtras();
  const m = useReminderMutations();
  const reminded = picked.filter((n) => n.reminder);
  return (
    <>
      <Popover.Close ref={closeRef} className="hidden" />
      <ReminderPicker
        reminder={picked[0]?.reminder ?? null}
        onApply={(body) => {
          for (const n of picked) m.set.mutate({ noteId: n.id, body });
        }}
        onDelete={
          extras && reminded.length > 0
            ? () => {
                for (const n of reminded) m.remove.mutate(n.id);
              }
            : undefined
        }
        onDone={() => closeRef.current?.click()}
      />
    </>
  );
}

/** How long Keep's bar takes to slide in, and out. */
const SLIDE_MS = 218;

/**
 * Keep's selection bar (MATRIX SEL-01): it slides over the header while notes
 * are selected, and back out with what it last showed.
 */
export function SelectionBar() {
  const { t } = useTranslation('notes');
  const selected = useSelectionStore((s) => s.selected);
  const selectMany = useSelectionStore((s) => s.selectMany);
  const { isSuccess } = useQuery(notesQuery);
  const picked = useSelectedNotes();
  const count = picked.length;

  // A note that is gone (deleted elsewhere, no longer shared) is not selected.
  useEffect(() => {
    if (isSuccess && count < selected.size) selectMany(picked.map((n) => n.id));
  }, [isSuccess, count, selected, picked, selectMany]);
  useEffect(() => {
    if (count > 0) announce(t('selectedSpoken', { count }));
  }, [count, t]);

  const [last, setLast] = useState(picked);
  if (count > 0 && last !== picked) setLast(picked);
  const { mounted, entered } = useMountTransition(count > 0, SLIDE_MS);
  if (!mounted) return null;
  return <Bar picked={count > 0 ? picked : last} open={count > 0} entered={entered} />;
}

/**
 * The bar itself, measured on keep.google.com: 63px over the header's line, a
 * 60px clear button and "n notas selecionadas" in Google Sans 22, then 44px
 * actions on a 54px pitch in Keep's blue: pin, palette, remind (one note
 * only), archive, more. Where that does not fit, the words wrap and the clear
 * button is squeezed, and the last action runs off the window's edge; whoever
 * asked for reflow gets it all.
 */
function Bar({ picked, open, entered }: { picked: FullNote[]; open: boolean; entered: boolean }) {
  const { t } = useTranslation('notes');
  const clear = useSelectionStore((s) => s.clear);
  const covered = useHeaderCovered();
  const scrolled = useScrolled();
  // Keep's Trash: a selection of trashed notes is restored or deleted forever.
  const inTrash = picked.every((n) => n.trashedAt !== null);
  return (
    <div
      data-testid="selection-bar"
      inert={!open}
      className={`fixed inset-x-0 top-0 z-40 h-(--topbar-h) pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] transition-[opacity,translate] duration-[218ms] ease-in motion-reduce:transition-none max-md:bg-surface max-md:pt-[env(safe-area-inset-top)] ${
        covered ? `bg-surface ${headerEdgeClass(scrolled)}` : ''
      } ${entered ? '' : '-translate-y-5 opacity-0'}`}
    >
      {/* 63px in a narrow window too: there it hides the line of a 56px header. */}
      <div className="flex h-[63px] items-center bg-surface max-md:h-full">
        <button
          type="button"
          aria-label={t('clearSelection')}
          data-tooltip={t('clearSelection')}
          className={`${headerButtonClass} compact:min-w-0 compact:shrink reflow:[clip-path:none] ml-[5px] h-[60px] w-[60px] flex-none compact:px-[5px] compact:[clip-path:ellipse()]`}
          onClick={clear}
        >
          <Icon svg={closeSvg} size={24} />
        </button>
        <span className="reflow:ml-1 compact:overflow-visible reflow:overflow-hidden compact:whitespace-normal mr-auto ml-[17px] truncate font-display text-(--k-menu-text) text-[22px] leading-7">
          {t('selectedCount', { count: picked.length })}
        </span>
        <div className="reflow:pr-1 flex flex-none items-center pr-[12px]">
          {inTrash ? <TrashActions picked={picked} /> : <NoteActions picked={picked} />}
        </div>
      </div>
    </div>
  );
}

function TrashActions({ picked }: { picked: FullNote[] }) {
  const { t } = useTranslation('trash');
  const board = useBoardActions();
  const m = useNoteMutations();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <BarButton
        svg={deleteForeverSvg}
        label={t('deleteForever')}
        onClick={() => setAsking(true)}
      />
      <BarButton svg={restoreSvg} label={t('restore')} onClick={() => board.restore(picked)} />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        text={t('confirmDeleteForever', { count: picked.length })}
        confirmLabel={t('common:delete')}
        onConfirm={() => {
          m.deleteForever(picked.map((n) => n.id));
          board.deselect();
        }}
      />
    </>
  );
}

function NoteActions({ picked }: { picked: FullNote[] }) {
  const { t } = useTranslation('notes');
  const viewOrder = useUiStore((s) => s.viewNoteIds);
  const board = useBoardActions();
  const m = useNoteMutations();
  const collaboratorM = useCollaboratorMutations();
  const extras = useExtras();
  const google = useGoogleIntegration();
  const copyToGoogleDocs = useCopyToGoogleDocs();
  const thing = useSearchedThing();
  // Panels the menu opens, hung from its button (an item cannot own a popover).
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const [panel, setPanel] = useState<'labels' | 'reminder' | null>(null);
  const [showShare, setShowShare] = useState(false);

  const first = picked[0]!;
  const allPinned = picked.every((n) => n.pinned);
  const allArchived = picked.every((n) => n.archived);
  const same = <T,>(of: (n: FullNote) => T, otherwise: T) =>
    picked.every((n) => of(n) === of(first)) ? of(first) : otherwise;
  const patchAll = (patch: PatchNoteState) => {
    for (const { id } of picked) m.patchState.mutate({ id, patch });
  };
  /** From the top of the board down, whatever order they were picked in. */
  const inViewOrder = [...picked].sort((a, b) => viewOrder.indexOf(a.id) - viewOrder.indexOf(b.id));
  // Only the owner may invite, or put a note away for good: these leave the
  // notes that somebody else shared with me alone.
  const owned = inViewOrder.filter((n) => n.role === 'owner');
  // Keep reminds of one note at a time; the extras of the whole selection.
  const remindable = extras || picked.length === 1;

  const invite = (emails: string[], role: InviteRole) => {
    for (const { id: noteId } of owned) collaboratorM.invite.mutate({ noteId, emails, role });
    setShowShare(false);
    board.deselect();
  };

  return (
    <>
      <BarButton
        svg={allPinned ? pinFilledSvg : pinSvg}
        label={allPinned ? t('bulkUnpin') : t('bulkPin')}
        onClick={() => board.togglePin(picked)}
      />
      <PalettePopover
        color={same((n) => n.color, 'default')}
        background={same((n) => n.background, 'none')}
        onColor={(color) => patchAll({ color })}
        onBackground={(background) => patchAll({ background })}
        triggerClassName={barButtonClass}
        triggerStyle={{ width: 44, height: 44 }}
        iconSize={24}
        placement="bar"
      />
      {/* Five 44px targets crowd a 360px phone: there the reminder is in the menu. */}
      {remindable && (
        <Popover.Root>
          <Popover.Trigger
            aria-label={t('reminders:addReminder')}
            data-tooltip={t('reminders:addReminder')}
            className={`${barButtonClass} max-md:hidden`}
          >
            <Icon svg={addAlertSvg} size={24} />
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner className="z-50" sideOffset={0} align="end" alignOffset={-2}>
              <Popover.Popup
                aria-label={t('reminders:remindLater')}
                className={`outline-none ${HALF_PIXEL_UP}`}
              >
                <BulkReminderPicker picked={picked} />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
      <BarButton
        svg={allArchived ? unarchiveSvg : archiveSvg}
        label={allArchived ? t('unarchiveNote') : t('archiveNote')}
        onClick={() => (allArchived ? board.unarchive(picked) : board.archive(picked))}
      />
      <Menu.Root modal={false}>
        <Menu.Trigger
          ref={moreRef}
          aria-label={t('more')}
          data-tooltip={t('more')}
          className={barButtonClass}
        >
          <Icon svg={moreSvg} size={24} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="z-50" sideOffset={0} align="end">
            <Menu.Popup className={`${keepMenuPopupClass} ${HALF_PIXEL_UP}`}>
              <Menu.Item className={keepMenuItemClass} onClick={() => setPanel('labels')}>
                {picked.some((n) => n.labelIds.length > 0)
                  ? t('labels:changeLabels')
                  : t('labels:addLabel')}
              </Menu.Item>
              {remindable && (
                <Menu.Item
                  className={`${keepMenuItemClass} md:hidden`}
                  onClick={() => setPanel('reminder')}
                >
                  {t('reminders:addReminder')}
                </Menu.Item>
              )}
              <Menu.Item className={keepMenuItemClass} onClick={() => void board.copy(picked)}>
                {t('makeACopy')}
              </Menu.Item>
              {google.available && (
                <Menu.Item
                  className={keepMenuItemClass}
                  onClick={() => void copyToGoogleDocs(inViewOrder.map((n) => n.id))}
                >
                  {t('editor:copyToGoogleDocs')}
                </Menu.Item>
              )}
              {thing && picked.every(canEditContent) && (
                <Menu.Item
                  className={keepMenuItemClass}
                  onClick={() => board.takeOutOf(thing, picked)}
                >
                  {t('search:removeFromResults')}
                </Menu.Item>
              )}
              {/* Sharing several notes at once and merging them are OpenKeep
                  extras: Keep's selection menu has neither. */}
              {extras && owned.length > 0 && (
                <Menu.Item className={keepMenuItemClass} onClick={() => setShowShare(true)}>
                  {t('sharing:collaborator')}
                </Menu.Item>
              )}
              {/* The first one on the screen is the one that stays. */}
              {extras && owned.length > 1 && (
                <Menu.Item
                  className={keepMenuItemClass}
                  onClick={() => {
                    board.deselect();
                    m.mergeWithToast(owned.map((n) => n.id));
                  }}
                >
                  {t('mergeNotes')}
                </Menu.Item>
              )}
              <Menu.Item className={keepMenuLastItemClass} onClick={() => board.remove(picked)}>
                {picked.length > 1
                  ? t('deleteNotes')
                  : first.role === 'owner'
                    ? t('deleteNote')
                    : t('removeMyself')}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>

      {panel && (
        <Panel
          anchor={moreRef}
          label={
            panel === 'reminder'
              ? t('reminders:remindLater')
              : t(picked.length > 1 ? 'labels:labelNotes' : 'labels:labelNote')
          }
          className={panel === 'labels' ? labelPickerPopupClass : 'outline-none'}
          onClose={() => setPanel(null)}
        >
          {panel === 'labels' ? (
            <BulkLabelPicker notes={picked} />
          ) : (
            <BulkReminderPicker picked={picked} />
          )}
        </Panel>
      )}

      {showShare && (
        <ShareDialog
          open
          onOpenChange={setShowShare}
          collaborators={[]}
          isOwner
          mayShare
          subtitle={t('sharing:shareCount', { count: owned.length })}
          inviting={collaboratorM.invite.isPending}
          onInvite={invite}
          onRemove={() => {}}
        />
      )}
    </>
  );
}

/** A panel that an item of the menu opened, where the menu was. */
function Panel({
  anchor,
  label,
  className,
  onClose,
  children,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  label: string;
  className: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Portal>
        <Popover.Positioner className="z-50" anchor={anchor} sideOffset={0} align="end">
          <Popover.Popup aria-label={label} className={`${className} ${HALF_PIXEL_UP}`}>
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
