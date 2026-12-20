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

// Keep's text buttons: 8px 24px, Google Sans 14px medium, a 4% wash on hover.
const buttonClass =
  'rounded-[4px] px-6 py-2 font-display font-medium text-sm leading-5 tracking-[0.25px] outline-none focus-visible:ring-2 focus-visible:ring-(--primary)';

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

  // Measured on keep.google.com 2026-12-19 (English and pt-BR): 430px wide,
  // 24px in, centred on whole pixels; the title Google Sans 16px medium with
  // 16px under it, the text Roboto 14px with 24px under it; the answers on a
  // 40px row that eats 16px of the bottom padding, 16px apart; the × 26px,
  // 8px from the corner; the page under a 45% veil.
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-(--k-dialog-scrim)" />
        <AlertDialog.Popup
          ref={popupRef}
          initialFocus={popupRef}
          className="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 w-[430px] max-w-[calc(100vw-32px)] rounded-lg bg-surface p-6 shadow-(--elevation-3) outline-none"
        >
          <AlertDialog.Title className="pr-2 pb-4 font-display font-medium text-(--k-menu-text) text-base leading-6 tracking-[0.1px]">
            {t('pendingTitle')}
          </AlertDialog.Title>
          <AlertDialog.Description className="pb-6 font-sans text-(--k-menu-text) text-sm leading-5 tracking-[0.2px]">
            {t('pendingBody', { email: owner?.email ?? '' })}
          </AlertDialog.Description>
          <div className="-mb-4 flex h-10 items-start justify-end">
            <button
              type="button"
              className={`${buttonClass} mr-4 text-(--k-close-text) hover:bg-(--k-alert-button-hover)`}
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
              className={`${buttonClass} text-primary hover:bg-(--k-alert-primary-hover)`}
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
