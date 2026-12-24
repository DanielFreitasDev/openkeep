import type { FullNote } from '@openkeep/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBoardActions } from '../../hooks/use-board-actions.js';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { hasGoogleTask, isShared } from '../../lib/board-actions.js';
import { notesQuery } from '../../lib/notes-api.js';
import { sessionQuery } from '../../lib/queries.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { useUiStore } from '../../stores/ui.js';
import { ConfirmDialog } from './ConfirmDialog.js';

const isMine = (note: FullNote) => note.role === 'owner';

/**
 * Keep's questions before notes go (MATRIX BOARD-03). When others are on them:
 * what happens to them for everyone else, or for me when they are not mine. My
 * own go to the trash; I leave the others. Then, when a reminder is kept in
 * Google Tasks: whether its task goes too.
 */
export function DeleteNotesDialog({
  notes,
  onOpenChange,
  onAccept,
}: {
  notes: FullNote[];
  onOpenChange: (open: boolean) => void;
  /** Before anything goes: an open note closes first. */
  onAccept?: () => void;
}) {
  const { t } = useTranslation('notes');
  const board = useBoardActions();
  const qc = useQueryClient();
  const { remove } = useCollaboratorMutations();
  const { letGo } = useReminderMutations();
  const { data: session } = useQuery(sessionQuery);
  const show = useSnackbarStore((s) => s.show);

  const [agreed, setAgreed] = useState(!notes.some(isShared));
  const movingOn = useRef(false);

  const count = notes.length;
  const withTask = notes.filter((n) => hasGoogleTask(qc, n));
  const mine = notes.filter(isMine);
  const theirs = notes.filter((n) => !isMine(n));
  const text = notes.some((n) => !isShared(n))
    ? t('deleteSomeShared')
    : theirs.length === 0
      ? t('deleteMine', { count })
      : mine.length === 0
        ? t('deleteTheirs', { count })
        : t('deleteMineAndTheirs');

  const accept = () => {
    onAccept?.();
    board.trash(mine);
    const userId = session?.user.id;
    if (theirs.length === 0 || !userId) return;
    for (const { id: noteId } of theirs) remove.mutate({ noteId, userId });
    board.deselect();
    if (count === 1) show({ message: t('noteDeleted') });
  };

  /** The tasks are let go of first, or they would leave Google Tasks with their notes. */
  const acceptWithoutTasks = () =>
    void Promise.all(withTask.map((n) => letGo.mutateAsync(n.id))).then(accept, () =>
      show({ message: t('common:saveFailed') }),
    );

  if (agreed) {
    return (
      <ConfirmDialog
        key="tasks"
        open={count > 0}
        onOpenChange={onOpenChange}
        title={t('deleteTasksTitle', { count })}
        text={t('deleteTasksText', { count })}
        confirmLabel={t('deleteBoth')}
        cancelLabel={t('deleteNoteOnly')}
        closable
        onConfirm={accept}
        onCancel={acceptWithoutTasks}
      />
    );
  }
  return (
    <ConfirmDialog
      key="sharing"
      open={count > 0}
      // The second question takes the place of the first.
      onOpenChange={(open) => !movingOn.current && onOpenChange(open)}
      title={t('deleteTitle', { count })}
      text={text}
      confirmLabel={t('common:delete')}
      onConfirm={() => {
        if (withTask.length === 0) return accept();
        movingOn.current = true;
        setAgreed(true);
      }}
    />
  );
}

/** The question asked from the board: a card's menu, the selection bar or a key. */
export function DeletePrompt() {
  const ids = useUiStore((s) => s.deletePrompt);
  const setDeletePrompt = useUiStore((s) => s.setDeletePrompt);
  const { data: corpus } = useQuery(notesQuery);
  if (!ids) return null;
  const notes = ids.flatMap((id) => corpus?.find((n) => n.id === id && !n.trashedAt) ?? []);
  return (
    <DeleteNotesDialog notes={notes} onOpenChange={(open) => !open && setDeletePrompt(null)} />
  );
}
