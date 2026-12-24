import type { Collaborator, FullNote, InviteRole, ShareKeepShareesResult } from '@openkeep/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../lib/api.js';
import type { DraftInvite } from '../lib/drafts.js';
import { mergeNote, removeNote } from '../lib/note-selectors.js';
import { notesQuery } from '../lib/notes-api.js';
import { sessionQuery } from '../lib/queries.js';
import { useSnackbarStore } from '../stores/snackbar.js';

/** Why the server would not add someone, in our words. */
const REFUSED: Record<string, string> = {
  collaborator_not_registered: 'keepNoAccount',
  sharing_disabled_for_target: 'keepNotAccepting',
  collaborator_limit_reached: 'tooManyPeople',
  already_collaborator: 'emailExists',
  sharing_disabled: 'sharingOff',
};

export function useCollaboratorMutations() {
  const queryClient = useQueryClient();
  const { t } = useTranslation('sharing');
  const show = useSnackbarStore((s) => s.show);
  const { data: session } = useQuery(sessionQuery);

  const patchNote = (noteId: string, fn: (n: FullNote) => Partial<FullNote>) =>
    queryClient.setQueryData(notesQuery.queryKey, (old) => {
      const note = old?.find((n) => n.id === noteId);
      if (!old || !note) return old;
      return mergeNote(old, noteId, fn(note));
    });

  /** Adds people one by one, then says at once who could not be added, and why. */
  const invite = useMutation({
    mutationFn: async ({
      noteId,
      emails,
      role = 'collaborator',
    }: {
      noteId: string;
      emails: string[];
      role?: InviteRole;
    }) => {
      const refused = new Map<string, string[]>();
      for (const email of emails) {
        try {
          const collaborator = await api<Collaborator>(`/api/notes/${noteId}/collaborators`, {
            method: 'POST',
            body: { email, role },
          });
          patchNote(noteId, (n) => ({
            collaborators: [
              ...n.collaborators.filter((c) => c.userId !== collaborator.userId),
              collaborator,
            ],
          }));
        } catch (err) {
          const why = t((err instanceof ApiError && REFUSED[err.code]) || 'inviteFailed');
          refused.set(why, [...(refused.get(why) ?? []), email]);
        }
      }
      return refused;
    },
    onSuccess: (refused) => {
      if (refused.size === 0) return;
      const reasons = [...refused].map(([reason, people]) =>
        t('refusedFor', { reason: reason.replace(/\.$/, ''), people: people.join(', ') }),
      );
      show({ message: reasons.join('; ') });
    },
  });

  /** The people a draft was to be shared with, once its note exists. Resolves when all are answered for. */
  const inviteAll = (noteId: string, invites: DraftInvite[]) =>
    Promise.all(
      [...new Set(invites.map((i) => i.role))].map((role) => {
        const emails = invites.filter((i) => i.role === role).map((i) => i.email);
        return invite.mutateAsync({ noteId, emails, role });
      }),
    );

  const remove = useMutation({
    mutationFn: ({ noteId, userId }: { noteId: string; userId: string; onLeft?: () => void }) =>
      api<undefined>(`/api/notes/${noteId}/collaborators/${userId}`, { method: 'DELETE' }),
    onSuccess: (_d, { noteId, userId, onLeft }) => {
      if (userId === session?.user.id) {
        // I left — the note disappears from my board.
        queryClient.setQueryData(notesQuery.queryKey, (old) => removeNote(old, noteId));
        onLeft?.();
        return;
      }
      patchNote(noteId, (n) => ({
        collaborators: n.collaborators.filter((c) => c.userId !== userId),
      }));
    },
    onError: () => show({ message: t('common:saveFailed') }),
  });

  const setRole = useMutation({
    mutationFn: ({ noteId, userId, role }: { noteId: string; userId: string; role: InviteRole }) =>
      api<Collaborator>(`/api/notes/${noteId}/collaborators/${userId}`, {
        method: 'PATCH',
        body: { role },
      }),
    onSuccess: (collaborator, { noteId }) =>
      patchNote(noteId, (n) => ({
        collaborators: n.collaborators.map((c) =>
          c.userId === collaborator.userId ? collaborator : c,
        ),
      })),
    onError: (err) => {
      show({ message: t((err instanceof ApiError && REFUSED[err.code]) || 'inviteFailed') });
    },
  });

  /**
   * Imported notes remember who Keep had them shared with. This is the owner's
   * click that turns some or all of those into collaborators — each through the
   * ordinary path on the server, which answers per person. Rejects only when
   * the request itself fails; a person who cannot be added is a result, not an error.
   */
  const shareKeepSharees = useMutation({
    mutationFn: ({ noteId, emails }: { noteId: string; emails?: string[] }) =>
      api<ShareKeepShareesResult>(`/api/notes/${noteId}/keep-sharees/share`, {
        method: 'POST',
        body: emails ? { emails } : {},
      }),
    onSuccess: (data, { noteId }) => {
      const added = data.results.flatMap((r) => (r.collaborator ? [r.collaborator] : []));
      if (added.length === 0) return;
      patchNote(noteId, (n) => ({
        collaborators: [
          ...n.collaborators,
          ...added.filter((a) => !n.collaborators.some((c) => c.userId === a.userId)),
        ],
      }));
    },
    onError: (err) => {
      show({ message: t((err instanceof ApiError && REFUSED[err.code]) || 'inviteFailed') });
    },
  });

  const forgetKeepSharees = useMutation({
    mutationFn: ({ noteId, email }: { noteId: string; email?: string }) =>
      api<undefined>(
        `/api/notes/${noteId}/keep-sharees${email ? `?email=${encodeURIComponent(email)}` : ''}`,
        { method: 'DELETE' },
      ),
    onSuccess: (_d, { noteId, email }) =>
      patchNote(noteId, (n) => {
        const left = email
          ? (n.keepSharees ?? []).filter((s) => s.email !== email.toLowerCase())
          : [];
        return left.length > 0 ? { keepSharees: left } : { keepSharees: undefined };
      }),
  });

  return { invite, inviteAll, remove, setRole, shareKeepSharees, forgetKeepSharees };
}
