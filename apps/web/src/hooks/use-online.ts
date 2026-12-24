import { useSyncExternalStore } from 'react';
import { connection } from '../lib/connection.js';
import { useExtras } from './use-extras.js';

/** Whether the page has a connection, as React state (see lib/connection.ts). */
export function useIsOnline() {
  return useSyncExternalStore(connection.subscribe, connection.isOnline, () => true);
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
