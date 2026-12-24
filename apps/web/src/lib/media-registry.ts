/**
 * Object URLs of attachments that exist only in this browser so far — media
 * added offline and still waiting in the upload queue (`media-outbox.ts`).
 * Kept apart from the queue so the URL helpers in `attachments-api.ts` can ask
 * without importing the queue (which imports them).
 */
const urls = new Map<string, string>();

export function localMediaUrl(id: string): string | undefined {
  return urls.get(id);
}

export function registerLocalMedia(id: string, blob: Blob): string {
  const existing = urls.get(id);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  urls.set(id, url);
  return url;
}

/** A drawing saved again before it got through: its new picture takes over. */
export function replaceLocalMedia(id: string, blob: Blob): string {
  unregisterLocalMedia(id);
  return registerLocalMedia(id, blob);
}

/**
 * Stop answering with the local copy. The URL itself is revoked a little
 * later, so a picture still on screen is not blanked before its server copy
 * has loaded.
 */
export function unregisterLocalMedia(id: string, revokeAfterMs = 30_000) {
  const url = urls.get(id);
  if (!url) return;
  urls.delete(id);
  if (revokeAfterMs <= 0) URL.revokeObjectURL(url);
  else setTimeout(() => URL.revokeObjectURL(url), revokeAfterMs);
}

export function clearLocalMedia() {
  for (const id of [...urls.keys()]) unregisterLocalMedia(id, 0);
}
