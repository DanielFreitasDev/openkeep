/**
 * What the service worker may write to the disk: whole answers, and none that
 * the server handed to a session that has unlocked its protected notes. On the
 * disk, those would outlive the fifteen-minute window the user agreed to; and
 * an error, or a sign-in that had run out, kept as a picture's file, would be
 * shown in its place for as long as the picture is.
 *
 * Keyed on our own header rather than on `no-store`: Better Auth's session
 * route sets that for its own reasons, and refusing to keep the session is
 * refusing to boot offline at all.
 */
export const mayBeKept = (response: Response): boolean =>
  response.status === 200 && !response.headers.has('x-openkeep-revealed');

/** Takes out of these caches what `mayBeKept` would not let in. */
export async function dropWhatMayNotBeKept(
  storage: Pick<CacheStorage, 'open'>,
  names: readonly string[],
): Promise<void> {
  for (const name of names) {
    const cache = await storage.open(name);
    for (const request of await cache.keys()) {
      const kept = await cache.match(request);
      if (kept && !mayBeKept(kept)) await cache.delete(request);
    }
  }
}
