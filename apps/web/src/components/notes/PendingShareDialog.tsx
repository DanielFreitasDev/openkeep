import { AlertDialog } from '@base-ui/react/alert-dialog';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import closeSvg from '../../assets/icons/close.svg?raw';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { useNoteMutations } from '../../hooks/use-note-mutations.js';
import { notesQuery } from '../../lib/notes-api.js';
import { sessionQuery } from '../../lib/queries.js';
import { useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';

const buttonClass =
  'rounded-[4px] px-6 py-2 font-display font-medium text-sm leading-5 tracking-[0.25px] outline-none hover:bg-(--k-close-hover) focus-visible:bg-(--k-close-hover)';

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
  const setPrompt = useUiStore((s) => s.setPendingSharePrompt);
  const navigate = useNavigate();
  const m = useNoteMutations();
  const collab = useCollaboratorMutations();
  const { data: notes } = useQuery(notesQuery);
  const { data: session } = useQuery(sessionQuery);
  const note = noteId ? notes?.find((n) => n.id === noteId) : undefined;
  const owner = note?.collaborators.find((c) => c.role === 'owner');
  const open = note !== undefined && note.pendingShareAt !== null;

  const close = () => setPrompt(null);

  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-(--scrim)" />
        <AlertDialog.Popup className="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 w-[480px] max-w-[calc(100vw-32px)] rounded-lg bg-surface px-6 pt-6 pb-2 shadow-(--elevation-3) outline-none">
          <AlertDialog.Title className="pr-8 pb-4 font-display text-(--k-menu-text) text-lg leading-6">
            {t('pendingTitle')}
          </AlertDialog.Title>
          <AlertDialog.Description className="pb-6 font-sans text-(--k-menu-text) text-sm leading-5 tracking-[0.2px]">
            {t('pendingBody', { email: owner?.email ?? '' })}
          </AlertDialog.Description>
          <div className="-mr-2 flex h-12 items-start justify-end gap-2">
            <button
              type="button"
              className={`${buttonClass} text-(--k-close-text)`}
              onClick={() => {
                if (!note || !session) return;
                close();
                collab.remove.mutate({ noteId: note.id, userId: session.user.id });
              }}
            >
              {t('pendingDelete')}
            </button>
            <button
              type="button"
              className={`${buttonClass} text-primary`}
              onClick={() => {
                if (!note) return;
                close();
                m.patchState.mutate({ id: note.id, patch: { pendingShareAt: null } });
                void navigate({
                  to: '.',
                  search: (old: Record<string, unknown>) => ({ ...old, note: note.id }),
                  resetScroll: false,
                });
              }}
            >
              {t('pendingOpen')}
            </button>
          </div>
          <AlertDialog.Close
            aria-label={t('pendingCancel')}
            className="absolute top-2 right-2 flex h-[26px] w-[26px] items-center justify-center rounded-full text-(--k-glyph) opacity-54 outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover)"
          >
            <Icon svg={closeSvg} size={18} />
          </AlertDialog.Close>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
