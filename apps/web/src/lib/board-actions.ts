import type { FullNote, PatchNoteState, ThingCategory } from '@openkeep/shared';
import { comparePositions, positionBefore } from '@openkeep/shared';
import { MutationObserver, onlineManager, type QueryClient } from '@tanstack/react-query';
import i18n from '../i18n/index.js';
import { announce } from '../stores/announcer.js';
import { remember } from '../stores/board-history.js';
import { useSelectionStore } from '../stores/selection.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useUiStore } from '../stores/ui.js';
import { googleIntegrationQuery } from './google-api.js';
import { currentAppHref } from './keep-history.js';
import { noteMutationKeys, writeNote } from './note-mutation-defaults.js';
import { noteWritesSettled } from './note-queue.js';
import { noteThings, topOf, upsertNote } from './note-selectors.js';
import { copyNote, notesQuery } from './notes-api.js';

/** Somebody besides its owner is on it. */
export const isShared = (note: FullNote) => note.role !== 'owner' || note.collaborators.length > 1;

/** Its reminder is a task in Google Tasks as well, which can be reached right now. */
export const hasGoogleTask = (qc: QueryClient, note: FullNote) =>
  note.reminder !== null &&
  qc.getQueryData(googleIntegrationQuery.queryKey)?.tasksSync === true &&
  onlineManager.isOnline();

export type BoardActions = ReturnType<typeof boardActions>;

/**
 * What is done to whole notes, from a card, the selection bar, the keyboard or
 * an open note (MATRIX BOARD-01; Keep's script, 2026-12-22). The notes that
 * change go to the top, each over the one before it; a snackbar says what was
 * done, counting them, and takes it back to the very place each had; and what
 * was selected no longer is.
 */
export function boardActions(qc: QueryClient) {
  const t = (key: string, count?: number) => i18n.t(`notes:${key}`, { count });
  const notesNow = () => qc.getQueryData(notesQuery.queryKey);
  // A write that fails says so itself, and offers to try again.
  const write = (key: readonly string[], vars: unknown) =>
    void writeNote(qc, key, vars).catch(() => undefined);
  const put = (id: string, patch: PatchNoteState) =>
    write(noteMutationKeys.patchState, { id, patch });
  const putBack = ({ id, pinned, archived, position }: FullNote) =>
    put(id, { pinned, archived, position });
  const deselect = () => useSelectionStore.getState().clear();

  /** Puts notes on top, the last one highest, and gives the way there and back. */
  const move = (notes: FullNote[], to: PatchNoteState) => {
    let position = topOf(notesNow());
    const moves = notes.map(({ id }, i) => {
      if (i > 0) position = positionBefore(position);
      return { id, patch: { ...to, position } };
    });
    const redo = () => {
      for (const { id, patch } of moves) put(id, patch);
    };
    redo();
    deselect();
    return { redo, undo: () => notes.forEach(putBack) };
  };

  const archive = (notes: FullNote[]) => {
    const changing = notes.filter((n) => !n.archived && !n.trashedAt);
    if (changing.length === 0) return;
    remember(
      move(changing, { archived: true, pinned: false }),
      notes.every((n) => n.pinned)
        ? t('notesUnpinnedAndArchived', notes.length)
        : notes.some((n) => n.pinned)
          ? t('someUnpinnedAndArchived')
          : changing.length < notes.length
            ? t('someArchived')
            : t('notesArchived', notes.length),
    );
  };

  const unarchive = (notes: FullNote[]) => {
    const changing = notes.filter((n) => n.archived && !n.trashedAt);
    if (changing.length === 0) return;
    remember(move(changing, { archived: false }), t('notesUnarchived', notes.length));
  };

  /**
   * Pins them, or unpins them when they all are. Only a note that leaves the
   * archive for it gets a snackbar and an Undo; the rest is said by `say`.
   */
  const togglePin = (notes: FullNote[], say = announce) => {
    const live = notes.filter((n) => !n.trashedAt);
    if (live.length === 0) return;
    if (live.every((n) => n.pinned)) {
      move(live, { pinned: false });
      return say(t('notesUnpinned', live.length));
    }
    const changing = live.filter((n) => !n.pinned);
    const step = move(changing, { pinned: true, archived: false });
    if (live.every((n) => n.archived)) remember(step, t('notesUnarchivedAndPinned', live.length));
    else if (live.some((n) => n.archived)) remember(step, t('someUnarchivedAndPinned'));
    else say(changing.length < live.length ? t('somePinned') : t('notesPinned', live.length));
  };

  /**
   * To the trash, my own notes. Notes that are all shared go without a word
   * and without an Undo: `remove` has asked about them. `onBack` hears that an
   * Undo has brought one back on the server.
   */
  const trash = (notes: FullNote[], onBack?: () => void) => {
    const changing = notes.filter((n) => !n.trashedAt);
    if (changing.length === 0) return;
    const redo = () => {
      for (const { id } of changing) write(noteMutationKeys.trash, id);
    };
    redo();
    deselect();
    if (changing.every(isShared)) return;
    const undo = () => {
      for (const { id, pinned, position } of changing) {
        void writeNote(qc, noteMutationKeys.restore, id).then(onBack, () => undefined);
        put(id, { pinned, position });
      }
    };
    remember(
      { redo, undo },
      changing.every((n) => n.pinned)
        ? t('notesUnpinnedAndTrashed', changing.length)
        : changing.some((n) => n.pinned)
          ? t('someUnpinnedAndTrashed')
          : t('notesTrashed', changing.length),
    );
  };

  /** Notes that others see, or whose reminder is a task too, go only once that is accepted. */
  const asksFirst = (notes: FullNote[]) =>
    notes.some((note) => isShared(note) || hasGoogleTask(qc, note));

  /** "Delete note", wherever it is. */
  const remove = (notes: FullNote[]) => {
    const live = notes.filter((n) => !n.trashedAt);
    if (asksFirst(live)) useUiStore.getState().setDeletePrompt(live.map((n) => n.id));
    else trash(live);
  };

  const restore = (notes: FullNote[]) => {
    const changing = notes.filter((n) => n.trashedAt);
    if (changing.length === 0) return;
    const redo = () => {
      let position = topOf(notesNow());
      for (const [i, { id }] of changing.entries()) {
        if (i > 0) position = positionBefore(position);
        write(noteMutationKeys.restore, id);
        put(id, { position });
      }
    };
    redo();
    deselect();
    if (changing.every(isShared)) return;
    const undo = () => {
      for (const { id } of changing) write(noteMutationKeys.trash, id);
    };
    remember({ redo, undo }, t('notesRestored', changing.length));
  };

  /** Notes just made, gone without a trace. */
  const unmake = (ids: string[]) => {
    for (const id of ids) {
      write(noteMutationKeys.trash, id);
      write(noteMutationKeys.deleteForever, id);
    }
  };

  /**
   * "Make a copy": from the last note to the first, so the copies are on top
   * in the order of their originals. Its Undo leaves no trace of them.
   */
  const copy = (notes: FullNote[]) => {
    const ids = [...notes].sort((a, b) => comparePositions(b, a)).map((n) => n.id);
    const run = () => {
      const made: string[] = [];
      const make = async () => {
        // Tried again after a request got lost, it goes on from where it was.
        for (const id of ids.slice(made.length)) {
          // What was typed in it goes first, a save made in this very moment included.
          await new Promise((resolve) => setTimeout(resolve, 0));
          await noteWritesSettled(id);
          const note = await copyNote(id);
          qc.setQueryData(notesQuery.queryKey, (old) => upsertNote(old, note));
          made.push(note.id);
        }
      };
      // Waits for the connection, like every other write.
      return { made, done: new MutationObserver<void>(qc, { mutationFn: make }).mutate() };
    };
    const fromArchive = currentAppHref().startsWith('/archive');
    let last = run();
    const step = {
      redo: () => {
        last = run();
        last.done.catch(() => undefined);
      },
      undo: () => {
        const { made, done } = last;
        const leave = () => unmake(made);
        void done.then(leave, leave);
      },
    };
    return last.done.then(
      () => remember(step, t(fromArchive ? 'unarchivedNotesCreated' : 'notesCreated', ids.length)),
      () => {
        const message = i18n.t('common:saveFailed');
        // Undo takes away the ones that were made before it failed.
        if (last.made.length > 0) remember(step, message);
        else useSnackbarStore.getState().show({ message });
      },
    );
  };

  /**
   * Save as template, and the same gesture back (an OpenKeep extra). Saving
   * MOVES the note to the shelf rather than copying it there: a template is a
   * state of the note, not a second copy of it to keep in step.
   */
  const toggleTemplate = ({ id, isTemplate }: FullNote) => {
    const set = (on: boolean) => put(id, { isTemplate: on });
    set(!isTemplate);
    remember(
      { redo: () => set(!isTemplate), undo: () => set(isTemplate) },
      t(isTemplate ? 'noteUnsavedAsTemplate' : 'noteSavedAsTemplate'),
    );
  };

  /**
   * Keep's "Remove from results": notes that do not belong in a "Things"
   * category leave it for good, for everyone on them (MATRIX SRCH-12). Keep
   * says nothing of it either.
   */
  const takeOutOf = (thing: ThingCategory, notes: FullNote[]) => {
    for (const note of notes) {
      if (!noteThings(note).includes(thing)) continue;
      const hiddenThings = [...(note.hiddenThings ?? []), thing];
      write(noteMutationKeys.patchContent, { id: note.id, patch: { hiddenThings } });
    }
    deselect();
  };

  /** A label on notes, or off them. Nothing is said, and Ctrl+Z on the board takes it back. */
  const label = (noteIds: string[], labelId: string, on: boolean) => {
    if (noteIds.length === 0) return;
    const set = (to: boolean) => {
      for (const noteId of noteIds) {
        write(noteMutationKeys.setNoteLabel, { noteId, labelId, on: to });
      }
    };
    set(on);
    remember({ redo: () => set(on), undo: () => set(!on) });
  };

  return {
    deselect,
    archive,
    unarchive,
    togglePin,
    trash,
    asksFirst,
    remove,
    restore,
    copy,
    unmake,
    toggleTemplate,
    takeOutOf,
    label,
  };
}
