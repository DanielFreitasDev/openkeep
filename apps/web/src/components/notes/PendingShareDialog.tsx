import { AlertDialog } from '@base-ui/react/alert-dialog';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import closeSvg from '../../assets/icons/close.svg?raw';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { useNoteMutations } from '../../hooks/use-note-mutations.js';
import { notesQuery } from '../../lib/notes-api.js';
import { sessionQuery } from '../../lib/queries.js';
import { useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';
import {
  alertAnswersClass,
  alertCancelClass,
  alertConfirmClass,
  alertPopupClass,
  alertTextClass,
  alertTitleClass,
} from './ConfirmDialog.js';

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
  // Keep focuses the question itself, not one of its answers.
  const popupRef = useRef<HTMLDivElement>(null);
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

  // Keep's question box (ConfirmDialog) with an × of its own, 26px and 8px
  // from the corner, since both answers here decide something.
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-(--k-dialog-scrim)" />
        <AlertDialog.Popup ref={popupRef} initialFocus={popupRef} className={alertPopupClass}>
          <AlertDialog.Title className={alertTitleClass}>{t('pendingTitle')}</AlertDialog.Title>
          <AlertDialog.Description className={alertTextClass}>
            {t('pendingBody', { email: owner?.email ?? '' })}
          </AlertDialog.Description>
          <div className={alertAnswersClass}>
            <button
              type="button"
              className={alertCancelClass}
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
              className={alertConfirmClass}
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
            data-tooltip={t('pendingCancel')}
            className="absolute top-2 right-2 flex h-[26px] w-[26px] items-center justify-center rounded-full text-(--k-glyph) opacity-54 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:bg-(--k-hover-strong) focus-visible:opacity-87"
          >
            <Icon svg={closeSvg} size={18} />
          </AlertDialog.Close>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
