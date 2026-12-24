import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { hasUnsavedInk } from '../lib/drawing-pages.js';
import { hasMemoryOnlyMedia } from '../lib/media-outbox.js';

/**
 * Warn before unload while offline with writes still pending — the window
 * where a reload can outrun both the draft mirror and the persisted outbox —
 * and, online or not, while a picture or recording the browser had no room to
 * store is still waiting to upload, or there is ink on the paper of the drawing
 * editor that no note has yet: closing the page would lose it.
 */
export function useUnsavedGuard() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasMemoryOnlyMedia() || hasUnsavedInk()) {
        e.preventDefault();
        return;
      }
      if (navigator.onLine) return;
      const pending = queryClient
        .getMutationCache()
        .getAll()
        .some((m) => m.state.status === 'pending');
      if (pending) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [queryClient]);
}
