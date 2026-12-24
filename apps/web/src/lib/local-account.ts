import type { FullNote } from '@openkeep/shared';
import type { QueryClient } from '@tanstack/react-query';
import { onlineManager } from '@tanstack/react-query';
import { del as legacyDel } from 'idb-keyval';
import { sessionFound } from '../stores/session-lost.js';
import { OFFLINE_NOTICE_MS, serverGone } from './connection.js';
import { clearAllDrafts, listUndeliveredIds, listUnmadeIds, readUnmade } from './drafts.js';
import { accountDb, deleteAccountDb, listAccountDbs } from './local-db.js';
import {
  hydrateQueries,
  type Persistence,
  restoreOutbox,
  startPersistence,
} from './local-persist.js';
import { hasUnsyncedMedia, startMediaOutbox, stopMediaOutbox } from './media-outbox.js';
import { sessionQuery } from './queries.js';
import { SHARE_CACHE } from './share-target.js';

/**
 * Which account this browser's local data belongs to, and the gate that keeps
 * it that way (DECISIONS #63).
 *
 * The page boots from the account it last ran as (a pointer in localStorage)
 * so an offline cold start has a corpus to show. Nothing that WRITES — the
 * outbox replay, the media queue — starts until the session confirms the same
 * account: a cookie for somebody else (a sign-in in another tab, or after the
 * last session expired) must never send one account's queued writes as
 * another. When the session names a different account, everything local is
 * wiped and the page starts over.
 */

const POINTER = 'openkeep:local-account';
/** localStorage keys that hold account data (label ids) rather than device preferences. */
const ACCOUNT_LOCAL_KEYS = ['openkeep-collapsed-labels'];
/** Service-worker caches of API responses and attachments (sw.ts), plus the share hand-off. */
const SW_CACHES = ['api-reads', 'attachments', SHARE_CACHE];

type Session = NonNullable<Awaited<ReturnType<NonNullable<typeof sessionQuery.queryFn>>>>;

let active: { userId: string; persistence: Persistence } | null = null;
let activating: { userId: string; run: Promise<void> } | null = null;
/** The notes the boot read from disk: the persistence's starting point. */
let onDisk: { userId: string; notes: FullNote[] } | null = null;
let verified = false;

export function readAccountPointer(): string | null {
  try {
    return localStorage.getItem(POINTER);
  } catch {
    return null;
  }
}

function writeAccountPointer(userId: string | null) {
  try {
    if (userId) localStorage.setItem(POINTER, userId);
    else localStorage.removeItem(POINTER);
  } catch {
    // best-effort: without it the next offline boot simply starts empty
  }
}

export function activeAccountId(): string | null {
  return active?.userId ?? null;
}

/**
 * Before the first render: paint the last account's corpus and boot queries
 * into the cache. Reads only — writes wait for `activateAccount`.
 */
export async function bootLocalAccount(qc: QueryClient): Promise<void> {
  const userId = readAccountPointer();
  if (!userId) return;
  try {
    onDisk = { userId, notes: await hydrateQueries(qc, accountDb(userId)) };
  } catch (err) {
    console.warn('local data unavailable', err);
  }
}

/**
 * The shell's session check. Online, the server decides — once per page, then
 * the cached answer (refreshed in the background like any query). Offline, or
 * with the server unreachable, the session this browser last confirmed stands
 * in, so a cold start without a network still opens the board.
 */
export async function resolveSession(qc: QueryClient): Promise<Session | null> {
  const cached = qc.getQueryData(sessionQuery.queryKey);
  if (verified && cached) return cached;
  if (cached && !onlineManager.isOnline()) return cached;
  let waiting = true;
  const asked = qc.fetchQuery({ ...sessionQuery, staleTime: 0 }).finally(() => {
    waiting = false;
  });
  // A request to a machine that is not there can take minutes to fail, and
  // there is a board to show meanwhile.
  const answered = async () => {
    await new Promise((resolve) => setTimeout(resolve, OFFLINE_NOTICE_MS));
    if (waiting && (await serverGone())) throw new Error('server out of reach');
    return asked;
  };
  try {
    const fresh = await (cached ? Promise.race([asked, answered()]) : asked);
    verified = true;
    return fresh;
  } catch {
    // What this browser has queued waits for the server, too.
    if (cached) await serverGone();
    return cached ?? null;
  }
}

/**
 * Make `userId` the account this browser keeps data for. Same account as last
 * time: restore and resume its outbox, start mirroring the cache and the media
 * queue. Another account: wipe everything local and reload, so no byte of the
 * previous account (cache, outbox, media, drafts, service-worker copies of its
 * API responses) is in reach of the new one. Resolves only when it is safe to
 * render the shell.
 */
export function activateAccount(qc: QueryClient, userId: string): Promise<void> {
  if (active?.userId === userId) return Promise.resolve();
  // The guard runs on every navigation (and on preloads): a second call while
  // the first is still restoring must not restore the outbox twice.
  if (activating?.userId !== userId) {
    const run = doActivate(qc, userId);
    activating = { userId, run };
    void run.finally(() => {
      if (activating?.run === run) activating = null;
    });
  }
  return activating.run;
}

async function doActivate(qc: QueryClient, userId: string): Promise<void> {
  const pointer = readAccountPointer();
  if (active || (pointer && pointer !== userId)) {
    await wipeLocalData();
    window.location.reload();
    // Never resolves: the page is going away.
    return new Promise(() => undefined);
  }
  sessionFound();
  writeAccountPointer(userId);
  const db = accountDb(userId);
  if (!pointer) {
    // First run for this account here: whatever an older account left behind
    // (a pointer lost to cleared site data) goes now.
    void wipeOtherAccounts(userId);
  }
  try {
    await restoreOutbox(qc, db);
  } catch (err) {
    console.warn('local outbox unavailable', err);
  }
  const persistence = startPersistence(qc, db, {
    onDisk:
      onDisk?.userId === userId
        ? onDisk.notes
        : await db.notes.values<FullNote>().catch(() => [] as FullNote[]),
  });
  onDisk = null;
  // Loaded before anything shows: a note opened without what is still to be
  // sent for it would be drawn on, or closed, as if that did not exist.
  await startMediaOutbox(qc, db).catch((err: unknown) =>
    console.warn('offline media unavailable', err),
  );
  active = { userId, persistence };
  void qc.resumePausedMutations();
  // The session changing hands under a running page (a sign-in in another
  // tab, noticed by a background refetch) gets the same treatment.
  qc.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.query.queryKey[0] !== 'session') return;
    const next = (event.query.state.data as Session | null | undefined)?.user.id;
    if (next && active && next !== active.userId) {
      void wipeLocalData().then(() => window.location.reload());
    }
  });
}

async function wipeOtherAccounts(keep: string) {
  for (const userId of await listAccountDbs()) {
    if (userId !== keep) await deleteAccountDb(userId);
  }
}

/** True when something done in this browser has not reached the server yet. */
export function hasUnsyncedChanges(qc: QueryClient): boolean {
  const pendingWrites = qc
    .getMutationCache()
    .getAll()
    .some((m) => m.state.status === 'pending');
  return (
    pendingWrites ||
    hasUnsyncedMedia() ||
    listUndeliveredIds().length > 0 ||
    // One thrown away is not missed, whatever it was still to be given.
    listUnmadeIds().some((id) => {
      const unmade = readUnmade(id);
      return unmade !== null && !unmade.trashed;
    })
  );
}

/**
 * Remove every trace of local account data from this browser: the account
 * databases (all of them), the service worker's copies of API responses and
 * attachments, the draft mirror, the pre-1.x outbox and the pointer. Used by
 * sign-out and by an account switch.
 */
export async function wipeLocalData(): Promise<void> {
  const current = active;
  active = null;
  verified = false;
  if (current) await current.persistence.stop().catch(() => undefined);
  stopMediaOutbox();
  const pointer = readAccountPointer();
  writeAccountPointer(null);
  const ids = new Set([...(await listAccountDbs()), ...(pointer ? [pointer] : [])]);
  if (current) ids.add(current.userId);
  await Promise.all([...ids].map((id) => deleteAccountDb(id)));
  await (async () => legacyDel('openkeep-outbox'))().catch(() => undefined);
  clearAllDrafts();
  for (const key of ACCOUNT_LOCAL_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      // best-effort
    }
  }
  if (typeof caches !== 'undefined') {
    await Promise.all(SW_CACHES.map((name) => caches.delete(name).catch(() => false)));
  }
}

/** Tests: forget the in-memory state without touching storage. */
export function resetLocalAccountForTests() {
  active = null;
  activating = null;
  verified = false;
}
