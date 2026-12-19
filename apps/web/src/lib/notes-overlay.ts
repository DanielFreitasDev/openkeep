import type { FullNote } from '@openkeep/shared';
import type { QueryClient } from '@tanstack/react-query';

/**
 * Local state the server does not know about yet, laid over every corpus it
 * sends (DECISIONS #63): writes still in the outbox and media still in the
 * upload queue. Without it, a refetch that lands before the replay — a
 * reconnect, a window focus — would briefly show the note as the server has
 * it and undo, on screen, what the user did offline.
 *
 * A registry rather than imports, so `notes-api` stays at the bottom of the
 * import graph.
 */
type Overlay = (list: FullNote[], client: QueryClient) => FullNote[];

const overlays: Overlay[] = [];

export function registerNotesOverlay(overlay: Overlay) {
  if (!overlays.includes(overlay)) overlays.push(overlay);
}

export function applyNotesOverlays(list: FullNote[], client: QueryClient): FullNote[] {
  return overlays.reduce((acc, overlay) => overlay(acc, client), list);
}
