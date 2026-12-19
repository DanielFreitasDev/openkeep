import type { NoteSort } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { settingsQuery } from '../lib/queries.js';

/**
 * The order the boards use. Sorting is an OpenKeep extra: with the extras off
 * Keep's own order (manual, draggable) applies, and a sort chosen while they
 * were on is remembered for when they come back but never applied meanwhile —
 * the menu that could change it is hidden too.
 */
export function useNoteSort(): NoteSort {
  const { data } = useQuery({
    ...settingsQuery,
    select: (s) => (s.openkeepExtras ? s.noteSort : 'manual'),
  });
  return data ?? 'manual';
}
