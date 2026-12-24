import type { ThingCategory } from '@openkeep/shared';
import { useSearch } from '@tanstack/react-router';

/** The "Things" tile the search on the screen goes by, also while one of its notes is open. */
export function useSearchedThing(): ThingCategory | undefined {
  return useSearch({ strict: false, select: (search) => search.thing });
}
