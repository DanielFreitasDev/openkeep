import type { FullNote } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useBoardActions } from '../../hooks/use-board-actions.js';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { isShared } from '../../lib/board-actions.js';
import { notesQuery } from '../../lib/notes-api.js';
import { sessionQuery } from '../../lib/queries.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { useUiStore } from '../../stores/ui.js';
import { ConfirmDialog } from './ConfirmDialog.js';

const isMine = (note: FullNote) => note.role === 'owner';

/**
 * Keep's question before notes that others are on go (MATRIX BOARD-03): what
 * happens to them for everyone else, or for me when they are not mine. My own
 * go to the trash; I leave the others.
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
  const { remove } = useCollaboratorMutations();
  const { data: session } = useQuery(sessionQuery);
  const show = useSnackbarStore((s) => s.show);

  const count = notes.length;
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

  return (
    <ConfirmDialog
      open={count > 0}
      onOpenChange={onOpenChange}
      title={t('deleteTitle', { count })}
      text={text}
      confirmLabel={t('common:delete')}
      onConfirm={accept}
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
