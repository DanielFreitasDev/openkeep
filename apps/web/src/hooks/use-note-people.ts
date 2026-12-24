import type { Collaborator, FullNote } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from '../lib/queries.js';

/** Everyone else on a shared note; nobody while it is only mine. */
export function useNotePeople(note: FullNote): Collaborator[] {
  const { data: session } = useQuery(sessionQuery);
  if (note.collaborators.length <= 1) return [];
  return note.collaborators.filter((c) => c.userId !== session?.user.id);
}
