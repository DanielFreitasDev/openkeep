import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../lib/api.js';
import { dropUnmade, patchUnmade, readUnmade } from '../lib/drafts.js';
import { notesQuery } from '../lib/notes-api.js';
import { PAGE } from '../lib/page.js';
import { useCollaboratorMutations } from './use-collaborator-mutations.js';
import { useLabelMutations } from './use-label-mutations.js';
import { useReminderMutations } from './use-reminder-mutations.js';

/** A "no" that asking again would not change. */
const isFinal = (err: unknown) =>
  err instanceof ApiError && err.status < 500 && ![401, 408, 429].includes(err.status);

/** The notes being given it at this moment. */
const giving = new Set<string>();

/**
 * Gives a note what only one that the server has, and not in the Trash, can be
 * given: its reminder, its people, and its labels unless they are in the
 * outbox. It is owed all of that until the server has answered, so that a
 * request that failed, or a page that closed, leaves it for the next start.
 */
export function useGiveRest() {
  const queryClient = useQueryClient();
  const { setNoteLabel } = useLabelMutations();
  const { set } = useReminderMutations();
  const { inviteAll } = useCollaboratorMutations();

  return async (id: string) => {
    const unmade = readUnmade(id);
    if (!unmade || unmade.trashed || giving.has(id)) return;
    giving.add(id);
    const { labelIds, labelsQueued, reminder, invites } = unmade;
    patchUnmade(id, { labelsQueued: true, openIn: PAGE });
    const note = queryClient.getQueryData(notesQuery.queryKey)?.find((n) => n.id === id);
    for (const labelId of labelsQueued ? [] : labelIds) {
      if (!note?.labelIds.includes(labelId)) {
        setNoteLabel.mutate({ noteId: id, labelId, on: true });
      }
    }
    const [reminded] = await Promise.all([
      !reminder ||
        set.mutateAsync({ noteId: id, body: reminder, owed: true }).then(() => true, isFinal),
      inviteAll(id, invites),
    ]);
    giving.delete(id);
    if (reminded) dropUnmade(id);
    else patchUnmade(id, { invites: [], openIn: undefined });
  };
}
