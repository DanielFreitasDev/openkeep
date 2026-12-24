import { useSyncExternalStore } from 'react';
import { connection, type Outage } from '../lib/connection.js';
import { useExtras } from './use-extras.js';

/** What the page's connection is missing, if anything, as React state (see lib/connection.ts). */
export function useOutage(): Outage | null {
  return useSyncExternalStore(connection.subscribe, connection.outage, () => null);
}

export function useIsOnline(): boolean {
  return useOutage() === null;
}

/**
 * Whether the page is in Keep's offline state: keep.google.com turns
 * read-mostly while it has no connection (MATRIX OFF-01…OFF-12). The composer
 * creates nothing, the note's text and checkboxes stop taking input, and the
 * card and editor toolbars dim to 25% and do nothing. With the OpenKeep
 * extras on, nothing is locked: OpenKeep keeps working local-first and queues
 * every write until the connection is back (DECISIONS #79).
 */
export function useOfflineLocked(): boolean {
  const online = useIsOnline();
  const extras = useExtras();
  return !online && !extras;
}
