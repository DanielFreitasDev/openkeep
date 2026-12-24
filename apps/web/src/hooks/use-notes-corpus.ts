import { useIsMutating, useQuery } from '@tanstack/react-query';
import { noteMutationKeys } from '../lib/note-mutation-defaults.js';
import { corpusConfirmedByServer, notesQuery } from '../lib/notes-api.js';

/**
 * The corpus, plus whether "not in it" may be read as "does not exist".
 *
 * On boot the board shows the device's own copy (local-persist.ts) before the
 * first fetch, so a link to a note made on another device or through the API
 * points past that copy. A view that closes itself when its note is missing
 * (the editor, the photo viewer) has to wait for the server's answer — or for
 * proof that there will be none: no network to ask (`fetchStatus` paused), or
 * a fetch that failed, which leaves the copy as all there is.
 */
export function useNotesCorpus() {
  const query = useQuery(notesQuery);
  const settled =
    query.isSuccess &&
    (corpusConfirmedByServer() || query.fetchStatus === 'paused' || query.errorUpdatedAt > 0);
  return { notes: query.data, settled };
}

/**
 * One note of it, for a view that is about that note alone.
 *
 * A note created and opened in the same breath (share target, app shortcut,
 * mobile FAB) is optimistic-only until its POST acks. On a cold boot the
 * corpus fetch can resolve in that window and overwrite the optimistic row,
 * which used to read as "this note does not exist": `gone` waits for it.
 */
export function useCorpusNote(noteId: string) {
  const { notes, settled } = useNotesCorpus();
  const note = notes?.find((n) => n.id === noteId);
  const creating = useIsMutating({
    mutationKey: noteMutationKeys.create,
    predicate: (m) => (m.state.variables as { id?: string } | undefined)?.id === noteId,
  });
  return { note, settled, gone: settled && !note && creating === 0 };
}
