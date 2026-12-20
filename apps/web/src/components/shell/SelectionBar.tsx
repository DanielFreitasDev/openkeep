import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import type { FullNote, InviteRole, NoteBackground, NoteColor } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import addAlertSvg from '../../assets/icons/add-alert.svg?raw';
import archiveSvg from '../../assets/icons/archive.svg?raw';
import closeSvg from '../../assets/icons/close.svg?raw';
import deleteForeverSvg from '../../assets/icons/delete-forever.svg?raw';
import moreSvg from '../../assets/icons/more-vert-24.svg?raw';
import pinSvg from '../../assets/icons/pin.svg?raw';
import pinFilledSvg from '../../assets/icons/pin-filled.svg?raw';
import restoreSvg from '../../assets/icons/restore-from-trash.svg?raw';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { useExtras } from '../../hooks/use-extras.js';
import { useNoteMutations } from '../../hooks/use-note-mutations.js';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { notesQuery } from '../../lib/notes-api.js';
import { useSelectionStore } from '../../stores/selection.js';
import { useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';
import { headerButtonClass } from '../IconButton.js';
import { BulkLabelPicker, labelPickerPopupClass } from '../labels/LabelPicker.js';
import { ConfirmDialog } from '../notes/ConfirmDialog.js';
import { PalettePopover } from '../notes/PalettePopover.js';
import { ReminderPicker } from '../notes/ReminderPicker.js';
import { ShareDialog } from '../notes/ShareDialog.js';

const menuItemClass =
  'flex cursor-default select-none items-center px-4 py-2 text-sm text-on-surface outline-none data-[highlighted]:bg-(--surface-hover)';

/**
 * One reminder for the whole selection. The picker only needs *a* reminder to
 * offer "Delete reminder", so it gets the first one found — deleting then
 * clears every note that has one, and setting overwrites all of them.
 */
function BulkReminderPicker({ picked }: { picked: FullNote[] }) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const m = useReminderMutations();
  return (
    <>
      <Popover.Close ref={closeRef} className="hidden" />
      <ReminderPicker
        reminder={picked.find((n) => n.reminder)?.reminder ?? null}
        onApply={(body) => {
          for (const n of picked) m.set.mutate({ noteId: n.id, body });
        }}
        onDelete={() => {
          for (const n of picked) if (n.reminder) m.remove.mutate(n.id);
        }}
        onDone={() => closeRef.current?.click()}
      />
    </>
  );
}

/** Keep's multi-select top bar: replaces the top bar while N > 0. */
export function SelectionBar() {
  const { t } = useTranslation('notes');
  const selected = useSelectionStore((s) => s.selected);
  const clear = useSelectionStore((s) => s.clear);
  const { data: notes } = useQuery(notesQuery);
  const viewOrder = useUiStore((s) => s.viewNoteIds);
  const m = useNoteMutations();
  const collaboratorM = useCollaboratorMutations();
  const extras = useExtras();
  // Panels the overflow menu opens, anchored under it (a menu item cannot own
  // a popover of its own).
  const [panel, setPanel] = useState<'labels' | 'reminder' | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [confirmDeleteForever, setConfirmDeleteForever] = useState(false);

  if (selected.size === 0) return null;
  const picked = (notes ?? []).filter((n) => selected.has(n.id));
  // Keep's Trash: a selection of trashed notes is restored or deleted forever.
  const inTrash = picked.length > 0 && picked.every((n) => n.trashedAt !== null);
  // Only the owner may invite, so a mixed selection shares the notes it can.
  const owned = picked.filter((n) => n.role === 'owner');
  /**
   * Merge order is BOARD order, not corpus order: the first note on screen is
   * the one that survives, and the user is looking at the board. Notes shared
   * by someone else are excluded — merging trashes the sources, which is not
   * ours to do.
   */
  const mergeable = [...owned].sort((a, b) => viewOrder.indexOf(a.id) - viewOrder.indexOf(b.id));

  const bulk = {
    pin: () => {
      const allPinned = picked.every((n) => n.pinned);
      for (const n of picked)
        m.patchState.mutate({ id: n.id, patch: { pinned: !allPinned, archived: false } });
      clear();
    },
    color: (color: NoteColor) => {
      for (const n of picked) m.patchState.mutate({ id: n.id, patch: { color } });
    },
    background: (background: NoteBackground) => {
      for (const n of picked) m.patchState.mutate({ id: n.id, patch: { background } });
    },
    archive: () => {
      for (const n of picked)
        m.patchState.mutate({ id: n.id, patch: { archived: true, pinned: false } });
      clear();
    },
    trash: () => {
      const ids = picked.map((n) => n.id);
      clear();
      m.trashManyWithUndo(ids);
    },
    copy: () => {
      for (const n of picked) m.copy.mutate(n.id);
      clear();
    },
    merge: () => {
      const ids = mergeable.map((n) => n.id);
      clear();
      m.mergeWithToast(ids);
    },
    invite: (email: string, role: InviteRole) => {
      for (const n of owned) collaboratorM.invite.mutate({ noteId: n.id, email, role });
      setShowShare(false);
      clear();
    },
  };

  const allPinned = picked.every((n) => n.pinned);
  const first = picked[0];
  const sharedColor =
    first && picked.every((n) => n.color === first.color) ? first.color : 'default';
  const sharedBackground =
    first && picked.every((n) => n.background === first.background) ? first.background : 'none';

  // Keep's selection bar, measured on keep.google.com: it takes the header's
  // place, a 60px clear button and "n notas selecionadas" in Google Sans 22,
  // then 44px actions on a 54px pitch in Keep's blue — pin, palette, remind,
  // archive, more.
  return (
    <div
      data-testid="selection-bar"
      className="fixed inset-x-0 top-0 z-40 flex h-(--topbar-h) items-center bg-surface pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] shadow-[inset_0_-1px_0_0_var(--k-header-line)] max-md:pt-[env(safe-area-inset-top)]"
    >
      <button
        type="button"
        aria-label={t('clearSelection')}
        data-tooltip={t('clearSelection')}
        className={`${headerButtonClass} ml-[5px] h-[60px] w-[60px] flex-none`}
        onClick={clear}
      >
        <Icon svg={closeSvg} size={24} />
      </button>
      <span className="ml-[17px] truncate font-display text-(--k-menu-text) text-[22px] leading-7">
        {t('selectedCount', { count: selected.size })}
      </span>
      {inTrash ? (
        <div className="ml-auto flex flex-none items-center pr-[12px]">
          <button
            type="button"
            aria-label={t('trash:deleteForever')}
            data-tooltip={t('trash:deleteForever')}
            className={barButtonClass}
            onClick={() => setConfirmDeleteForever(true)}
          >
            <Icon svg={deleteForeverSvg} size={24} />
          </button>
          <button
            type="button"
            aria-label={t('trash:restore')}
            data-tooltip={t('trash:restore')}
            className={barButtonClass}
            onClick={() => {
              for (const n of picked) m.restore.mutate(n.id);
              clear();
            }}
          >
            <Icon svg={restoreSvg} size={24} />
          </button>
          <ConfirmDialog
            open={confirmDeleteForever}
            onOpenChange={setConfirmDeleteForever}
            text={
              picked.length === 1
                ? t('trash:confirmDeleteForever')
                : t('trash:confirmDeleteForeverNotes', { count: picked.length })
            }
            confirmLabel={t('trash:deleteForever')}
            onConfirm={() => {
              for (const n of picked) m.deleteForever.mutate(n.id);
              clear();
            }}
          />
        </div>
      ) : (
        <div className="ml-auto flex flex-none items-center pr-[12px]">
          <button
            type="button"
            aria-label={allPinned ? t('bulkUnpin') : t('bulkPin')}
            data-tooltip={allPinned ? t('bulkUnpin') : t('bulkPin')}
            className={barButtonClass}
            onClick={bulk.pin}
          >
            <Icon svg={allPinned ? pinFilledSvg : pinSvg} size={24} />
          </button>
          <PalettePopover
            color={sharedColor}
            background={sharedBackground}
            onColor={bulk.color}
            onBackground={bulk.background}
            triggerClassName={barButtonClass}
            triggerStyle={{ width: 44, height: 44 }}
            iconSize={24}
            placement="bar"
          />
          {/* Five 44px targets crowd a 360px phone: there the reminder lives in
            the overflow menu instead. */}
          <Popover.Root>
            <Popover.Trigger
              aria-label={t('reminders:addReminder')}
              data-tooltip={t('reminders:addReminder')}
              className={`${barButtonClass} max-md:hidden`}
              style={{ width: 44, height: 44 }}
            >
              <Icon svg={addAlertSvg} size={24} />
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner className="z-50" sideOffset={0} align="end">
                <Popover.Popup className="outline-none">
                  <BulkReminderPicker picked={picked} />
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
          <button
            type="button"
            aria-label={t('archiveNote')}
            data-tooltip={t('archiveNote')}
            className={barButtonClass}
            onClick={bulk.archive}
          >
            <Icon svg={archiveSvg} size={24} />
          </button>
          <Menu.Root modal={false}>
            <Menu.Trigger
              aria-label={t('more')}
              data-tooltip={t('more')}
              className={barButtonClass}
              style={{ width: 44, height: 44 }}
            >
              <Icon svg={moreSvg} size={24} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner className="z-50" sideOffset={2} align="end">
                <Menu.Popup className="min-w-44 rounded-lg border border-(--outline-variant) bg-surface py-1.5 shadow-(--elevation-3)">
                  <Menu.Item className={menuItemClass} onClick={() => setPanel('labels')}>
                    {t('labels:addLabel')}
                  </Menu.Item>
                  <Menu.Item className={menuItemClass} onClick={bulk.copy}>
                    {t('makeACopy')}
                  </Menu.Item>
                  <Menu.Item
                    className={`${menuItemClass} md:hidden`}
                    onClick={() => setPanel('reminder')}
                  >
                    {t('reminders:addReminder')}
                  </Menu.Item>
                  <Menu.Item className={menuItemClass} onClick={bulk.trash}>
                    {t('deleteNote')}
                  </Menu.Item>
                  {/* Sharing several notes at once and merging them are OpenKeep
                    extras: Keep's selection menu has neither. */}
                  {extras && owned.length > 0 && (
                    <Menu.Item className={menuItemClass} onClick={() => setShowShare(true)}>
                      {t('sharing:collaborator')}
                    </Menu.Item>
                  )}
                  {extras && mergeable.length > 1 && (
                    <Menu.Item className={menuItemClass} onClick={bulk.merge}>
                      {t('mergeNotes')}
                    </Menu.Item>
                  )}
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        </div>
      )}

      {panel && (
        <Popover.Root open onOpenChange={(o) => !o && setPanel(null)}>
          {/* Anchored under the "more" button the item was picked from. */}
          <Popover.Trigger
            className="absolute top-full right-2 h-px w-px opacity-0"
            aria-hidden
            tabIndex={-1}
          />
          <Popover.Portal>
            <Popover.Positioner className="z-50" sideOffset={2} align="end">
              <Popover.Popup
                className={panel === 'labels' ? labelPickerPopupClass : 'outline-none'}
              >
                {panel === 'labels' ? (
                  <BulkLabelPicker notes={picked} />
                ) : (
                  <BulkReminderPicker picked={picked} />
                )}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}

      {showShare && (
        <ShareDialog
          open
          onOpenChange={setShowShare}
          collaborators={[]}
          isOwner
          subtitle={t('sharing:shareCount', { count: owned.length })}
          inviting={collaboratorM.invite.isPending}
          onInvite={bulk.invite}
          onRemove={() => {}}
        />
      )}
    </div>
  );
}

const barButtonClass =
  'mx-[5px] inline-flex h-11 w-11 flex-none items-center justify-center rounded-full text-(--k-select-bar-icon) outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover) data-[popup-open]:bg-(--k-hover)';
