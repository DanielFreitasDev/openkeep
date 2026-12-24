import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { useNoteMutations } from '../../hooks/use-note-mutations.js';
import { setEditorOrigin } from '../../lib/editor-origin.js';
import { notesQuery } from '../../lib/notes-api.js';
import { sessionQuery } from '../../lib/queries.js';
import { useUiStore } from '../../stores/ui.js';
import { ConfirmDialog } from './ConfirmDialog.js';

/**
 * Keep's safety question on the first open of a note someone shared (SHARE-02,
 * measured on keep.google.com 2026-12-19): "This note has been shared with
 * you" — who owns it, and a warning to open only notes from people you trust.
 * "Open note" accepts it for good; "Delete note" takes it off this person's
 * board (they leave the note; the owner's note is untouched); the × leaves it
 * waiting. One per app, driven by `ui.pendingSharePrompt`, so a card click and
 * a `#NOTE/<id>` link both end here.
 */
export function PendingShareDialog() {
  const { t } = useTranslation('sharing');
  const noteId = useUiStore((s) => s.pendingSharePrompt);
  const onPeople = useUiStore((s) => s.pendingSharePeople);
  const setPrompt = useUiStore((s) => s.setPendingSharePrompt);
  const navigate = useNavigate();
  const m = useNoteMutations();
  const collab = useCollaboratorMutations();
  const { data: notes } = useQuery(notesQuery);
  const { data: session } = useQuery(sessionQuery);
  const note = noteId ? notes?.find((n) => n.id === noteId) : undefined;
  const owner = note?.collaborators.find((c) => c.role === 'owner');

  return (
    <ConfirmDialog
      open={note !== undefined && note.pendingShareAt !== null}
      onOpenChange={(open) => !open && setPrompt(null)}
      title={t('pendingTitle')}
      text={t('pendingBody', { email: owner?.email ?? '' })}
      confirmLabel={t('pendingOpen')}
      cancelLabel={t('pendingDelete')}
      closable
      onConfirm={() => {
        if (!note) return;
        m.patchState.mutate({ id: note.id, patch: { pendingShareAt: null } });
        if (onPeople) setEditorOrigin(note.id, null, true);
        void navigate({
          to: '.',
          search: (old: Record<string, unknown>) => ({ ...old, note: note.id }),
          resetScroll: false,
        });
      }}
      onCancel={() => {
        if (!note || !session) return;
        collab.remove.mutate({ noteId: note.id, userId: session.user.id });
      }}
    />
  );
}
