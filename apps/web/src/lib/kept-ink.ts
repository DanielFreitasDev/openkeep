import type { Attachment, DrawingData } from '@openkeep/shared';
import { drawingDataUrl } from './attachments-api.js';

/** The service worker's cache of attachments (`sw.ts`). */
const CACHE = 'attachments';

/** Whether the ink of a drawing is on this device, and opens without a network. */
export async function isInkKept({ id, updatedAt }: Attachment): Promise<boolean> {
  if (!('caches' in globalThis)) return false;
  const kept = await caches.match(drawingDataUrl(id, updatedAt)).catch(() => undefined);
  return kept !== undefined;
}

/**
 * Hand the service worker the ink of a drawing just uploaded from here, as if
 * it had been opened since: it opens again without a network. What the cache
 * had of the drawing before this is of no more use.
 */
export async function keepInk(attachment: Attachment, drawing: DrawingData): Promise<void> {
  if (!navigator.serviceWorker?.controller) return;
  const cache = await caches.open(CACHE);
  const url = new URL(drawingDataUrl(attachment.id, attachment.updatedAt), window.location.origin);
  await cache.put(
    url,
    new Response(JSON.stringify(drawing), { headers: { 'content-type': 'application/json' } }),
  );
  for (const { url: kept } of await cache.keys()) {
    if (new URL(kept).pathname === url.pathname && kept !== url.href) await cache.delete(kept);
  }
}
