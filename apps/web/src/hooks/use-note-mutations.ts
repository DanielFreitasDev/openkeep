import type {
  CreateNote,
  FullNote,
  ItemPatchResult,
  ItemsReplacedResult,
  NoteContentResult,
  NoteStateResult,
  PatchNoteState,
} from '@openkeep/shared';
import { newId } from '@openkeep/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  type ContentVars,
  type ConvertVars,
  convertRefusal,
  type EmptyTrashVars,
  noteMutationKeys,
  type PatchItemVars,
} from '../lib/note-mutation-defaults.js';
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
  const deleteForeverMut = useMutation<void, Error, string>({
    mutationKey: noteMutationKeys.deleteForever,
  });
  /** Keep says it is done for one note, and nothing for several. */
  const deleteForever = (ids: string[]) => {
    for (const id of ids) deleteForeverMut.mutate(id);
    if (ids.length === 1) show({ message: t('noteDeleted') });
  };
  const emptyTrashMut = useMutation<void, Error, EmptyTrashVars>({
    mutationKey: noteMutationKeys.emptyTrash,
  });

  const copy = useMutation({
    mutationFn: (id: string) => apiNotes.copyNote(id),
    onSuccess: (note) => setNotes((old) => upsertNote(old, note)),
    onError: () => show({ message: t('common:saveFailed') }),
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
    onError: (err) => show({ message: convertRefusal(err) ?? t('common:saveFailed') }),
  });

  // Shown at once and queued behind what was typed, like any other edit.
  const convert = useMutation<FullNote, Error, ConvertVars>({
    mutationKey: noteMutationKeys.convert,
  });

  // List edits are outbox writes as well; the open editor makes its own with
  // `writeNote`, these are the ones a card makes.
  const uncheckAll = useMutation<ItemsReplacedResult, Error, string>({
    mutationKey: noteMutationKeys.uncheckAll,
  });
  const deleteChecked = useMutation<ItemsReplacedResult, Error, string>({
    mutationKey: noteMutationKeys.deleteChecked,
  });
  /** Ticking a box straight from a card (Keep does not make you open the note). */
  const patchItem = useMutation<ItemPatchResult | null, Error, PatchItemVars>({
    mutationKey: noteMutationKeys.patchItem,
  });

  /**
   * No Undo action, deliberately: the sources are recoverable from the trash,
   * but the survivor already holds the merged text — a button that only put
   * the sources back would leave every note duplicated. The pre-merge content
   * is one click away in the note's version history.
   */
  const mergeWithToast = (ids: string[]) => {
    if (ids.length < 2) return;
    // The promise, not a callback of `mutate`: React Query drops those once the
    // selection bar that asked has left the page, which it does right away.
    merge.mutateAsync(ids).then(
      () => show({ message: t('notesMerged', { count: ids.length }) }),
      () => undefined, // `onError` has said why.
    );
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
    convert,
    merge,
    mergeWithToast,
    uncheckAll,
    patchItem,
    deleteChecked,
    newNoteId: newId,
  };
}
