import type {
  CreateNote,
  FullNote,
  NoteContentResult,
  NoteStateResult,
  PatchNoteState,
} from '@openkeep/shared';
import { newId } from '@openkeep/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { checkItemWithCascade } from '../components/notes/checklist-logic.js';
import {
  deleteCheckedApi,
  patchItemApi,
  uncheckAllApi,
  updateCachedItems,
} from '../lib/items-api.js';
import { type ContentVars, noteMutationKeys } from '../lib/note-mutation-defaults.js';
import { mergeNote, upsertNote } from '../lib/note-selectors.js';
import * as apiNotes from '../lib/notes-api.js';
import { notesQuery } from '../lib/notes-api.js';
import { useSnackbarStore } from '../stores/snackbar.js';

/**
 * Cache policy (see ARCHITECTURE.md): no invalidate-on-success. Optimistic
 * merge on mutate; the HTTP response merges only mutated fields back. Undo is
 * an INVERSE MUTATION, never a cache rollback.
 */
export function useNoteMutations() {
  const queryClient = useQueryClient();
  const { t } = useTranslation('notes');
  const show = useSnackbarStore((s) => s.show);

  const setNotes = (updater: (list: FullNote[] | undefined) => FullNote[]) =>
    queryClient.setQueryData(notesQuery.queryKey, updater);

  // create/patchContent/patchState are the offline outbox: their lifecycle
  // (optimistic merge, ack merge, draft clearing, failure toast) is registered
  // once in note-mutation-defaults.ts so a queued mutation can be resumed
  // after a reload — components hold only the key.
  const create = useMutation<FullNote, Error, CreateNote & { id: string }>({
    mutationKey: noteMutationKeys.create,
  });

  const patchContent = useMutation<NoteContentResult, Error, ContentVars, { sentAt: number }>({
    mutationKey: noteMutationKeys.patchContent,
  });

  const patchState = useMutation<NoteStateResult, Error, { id: string; patch: PatchNoteState }>({
    mutationKey: noteMutationKeys.patchState,
  });

  // Trash, restore and delete are outbox writes too: done offline, they are
  // persisted and replayed in order with the note's other writes.
  const trash = useMutation<FullNote, Error, string>({ mutationKey: noteMutationKeys.trash });
  const restore = useMutation<FullNote, Error, string>({ mutationKey: noteMutationKeys.restore });
  const deleteForever = useMutation<void, Error, string>({
    mutationKey: noteMutationKeys.deleteForever,
  });
  const emptyTrashMut = useMutation<{ deleted: number }, Error, void>({
    mutationKey: noteMutationKeys.emptyTrash,
  });

  const copy = useMutation({
    mutationFn: (id: string) => apiNotes.copyNote(id),
    onSuccess: (note) => setNotes((old) => upsertNote(old, note)),
  });

  /** "Make a copy" on one note: Keep says "Note created" / "Nota criada.", with Undo. */
  const copyWithUndo = (id: string) =>
    copy.mutate(id, {
      onSuccess: (note) =>
        show({
          message: t('noteCreated'),
          actionLabel: t('common:undo'),
          onAction: () => trash.mutate(note.id),
        }),
    });

  /**
   * Merge: the first id survives with its own id, the rest are folded in and
   * trashed server-side — so the cache marks them trashed rather than dropping
   * them, exactly like a bulk trash.
   */
  const merge = useMutation({
    mutationFn: (ids: string[]) => apiNotes.mergeNotes(ids),
    onSuccess: (note, ids) =>
      setNotes((old) => {
        let next = upsertNote(old, note);
        for (const id of ids.slice(1)) {
          next = mergeNote(next, id, { trashedAt: new Date().toISOString(), pinned: false });
        }
        return next;
      }),
  });

  const convert = useMutation({
    mutationFn: ({ id, to, keepText }: { id: string; to: 'text' | 'list'; keepText?: boolean }) =>
      apiNotes.convertNote(id, to, keepText),
    onSuccess: (note) => setNotes((old) => upsertNote(old, note)),
  });

  const uncheckAll = useMutation({
    mutationFn: (id: string) => uncheckAllApi(id),
    onSuccess: (res) => setNotes((old) => mergeNote(old, res.noteId, { items: res.items })),
  });

  /**
   * Ticking a box straight from a card (Keep does not make you open the note).
   * The editor drives its own local rows, so this path only touches the cache.
   */
  const toggleItem = useMutation({
    mutationFn: ({
      noteId,
      itemId,
      checked,
    }: {
      noteId: string;
      itemId: string;
      checked: boolean;
    }) => patchItemApi(noteId, itemId, { checked }),
    onMutate: ({ noteId, itemId, checked }) =>
      updateCachedItems(queryClient, noteId, (items) =>
        checkItemWithCascade(items, itemId, checked),
      ),
    onSuccess: (result, { noteId }) =>
      updateCachedItems(queryClient, noteId, (items) => {
        const acked = new Map([result.item, ...result.cascaded].map((i) => [i.id, i]));
        return items.map((i) => acked.get(i.id) ?? i);
      }),
  });

  const deleteChecked = useMutation({
    mutationFn: (id: string) => deleteCheckedApi(id),
    onSuccess: (res) => setNotes((old) => mergeNote(old, res.noteId, { items: res.items })),
  });

  // ------------------------------------------------------------ with undo

  const archiveWithUndo = (note: FullNote) => {
    // Pinning is exclusive with archive (Keep: archiving unpins visually;
    // unarchive returns to OTHERS).
    patchState.mutate({ id: note.id, patch: { archived: true, pinned: false } });
    show({
      message: t('noteArchived'),
      actionLabel: t('common:undo'),
      onAction: () =>
        patchState.mutate({ id: note.id, patch: { archived: false, pinned: note.pinned } }),
    });
  };

  const unarchiveWithUndo = (note: FullNote) => {
    patchState.mutate({ id: note.id, patch: { archived: false } });
    show({
      message: t('noteUnarchived'),
      actionLabel: t('common:undo'),
      onAction: () => patchState.mutate({ id: note.id, patch: { archived: true } }),
    });
  };

  /**
   * Save as template, and the same gesture back.
   *
   * Saving MOVES the note to the shelf rather than copying it there: a
   * template is a state of the note, not a second copy of it — copying would
   * leave two things to keep in step and one of them to delete by hand. The
   * way back is this same menu item, and the snackbar offers it immediately,
   * because the note has just left the grid the click happened on.
   */
  const toggleTemplateWithUndo = (note: FullNote) => {
    const isTemplate = !note.isTemplate;
    patchState.mutate({ id: note.id, patch: { isTemplate } });
    show({
      message: t(isTemplate ? 'noteSavedAsTemplate' : 'noteUnsavedAsTemplate'),
      actionLabel: t('common:undo'),
      onAction: () => patchState.mutate({ id: note.id, patch: { isTemplate: !isTemplate } }),
    });
  };

  const trashWithUndo = (note: FullNote) => {
    trash.mutate(note.id);
    show({
      message: t('noteTrashed'),
      actionLabel: t('common:undo'),
      onAction: () => restore.mutate(note.id),
    });
  };

  /** Bulk trash (selection bar + Delete key): one snackbar restores them all. */
  const trashManyWithUndo = (ids: string[]) => {
    if (ids.length === 0) return;
    for (const id of ids) trash.mutate(id);
    show({
      message: t('notesTrashed', { count: ids.length }),
      actionLabel: t('common:undo'),
      onAction: () => {
        for (const id of ids) restore.mutate(id);
      },
    });
  };

  /**
   * No Undo action, deliberately: the sources are recoverable from the trash,
   * but the survivor already holds the merged text — a button that only put
   * the sources back would leave every note duplicated. The pre-merge content
   * is one click away in the note's version history.
   */
  const mergeWithToast = (ids: string[]) => {
    if (ids.length < 2) return;
    merge.mutate(ids, {
      onSuccess: () => show({ message: t('notesMerged', { count: ids.length }) }),
    });
  };

  const restoreWithUndo = (note: FullNote) => {
    restore.mutate(note.id);
    show({
      message: t('noteRestored'),
      actionLabel: t('common:undo'),
      onAction: () => trash.mutate(note.id),
    });
  };

  const togglePin = (note: FullNote) => {
    if (note.archived && !note.pinned) {
      // Keep parity: pinning an archived note unarchives it.
      patchState.mutate({ id: note.id, patch: { pinned: true, archived: false } });
      show({
        message: t('noteUnarchivedAndPinned'),
        actionLabel: t('common:undo'),
        onAction: () =>
          patchState.mutate({ id: note.id, patch: { pinned: false, archived: true } }),
      });
    } else {
      patchState.mutate({ id: note.id, patch: { pinned: !note.pinned } });
    }
  };

  return {
    create,
    patchContent,
    patchState,
    trash,
    restore,
    deleteForever,
    emptyTrash: emptyTrashMut,
    copy,
    copyWithUndo,
    convert,
    merge,
    mergeWithToast,
    uncheckAll,
    toggleItem,
    deleteChecked,
    archiveWithUndo,
    unarchiveWithUndo,
    toggleTemplateWithUndo,
    trashWithUndo,
    trashManyWithUndo,
    restoreWithUndo,
    togglePin,
    newNoteId: newId,
  };
}
