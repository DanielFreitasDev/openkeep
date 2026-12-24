import type { FullNote } from '@openkeep/shared';
import {
  type DehydratedState,
  hydrate,
  type Mutation,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { del as legacyDel, get as legacyGet } from 'idb-keyval';
import { create } from 'zustand';
import type { AccountDb } from './local-db.js';
import { applyNotesOverlays } from './notes-overlay.js';
import { PAGE, takeOver } from './page.js';

/**
 * Local-first persistence of one account (DECISIONS #63). Three things are
 * kept in its IndexedDB database and survive a reload, a closed browser and an
 * offline cold start:
 *
 * - the corpus (`['notes']`), one record per note, written as a diff — the
 *   cache replaces only the note objects that changed, so comparing references
 *   finds the handful to write without serializing thousands of notes on every
 *   keystroke;
 * - the small queries the shell boots from (session, settings, labels, meta);
 * - the outbox: every keyed note write still pending, paused or in flight, one
 *   record per write, so that a tab does not store its own over another's, with
 *   the name of the page that is to send it.
 *
 * What never reaches the disk: the session token (the cookie is the
 * credential; the client only needs to know who it is), and the content of a
 * protected note — a revealed note is stored the way the server sends it to a
 * session that has not unlocked (DECISIONS #41), so the reveal window cannot
 * outlive the fifteen minutes the user agreed to.
 */

const NOTES_KEY: QueryKey = ['notes'];
const NOTES_AT = 'notes:updatedAt';
const OUTBOX = 'outbox:';
/** Where versions before that kept all of them, as one list. */
const OUTBOX_LIST = 'outbox';
const SMALL_QUERIES = ['session', 'settings', 'labels', 'meta'] as const;
type SmallQuery = (typeof SMALL_QUERIES)[number];

interface StoredQuery {
  data: unknown;
  updatedAt: number;
}

/** Mutation keys whose lifecycle is registered with setMutationDefaults. */
export const OUTBOX_KEYS = new Set([
  'notes/create',
  'notes/patchContent',
  'notes/patchState',
  'notes/trash',
  'notes/restore',
  'notes/deleteForever',
  'notes/emptyTrash',
  'notes/convert',
  'labels/setNoteLabel',
  'items/create',
  'items/patch',
  'items/delete',
  'items/uncheckAll',
  'items/deleteChecked',
]);

export const keyOf = (key: readonly unknown[] | undefined) =>
  Array.isArray(key) ? key.join('/') : '';

/** A protected note as a session that has not unlocked would receive it. */
export function toStoredNote(note: FullNote): FullNote {
  if (!note.locked) return note;
  // Keep's sharee list is who the owner shared it with: as private as the text.
  // So is what its addresses lead to, and what was waved away: which of them,
  // and which of the "Things" it might be about.
  const {
    keepSharees: _keepSharees,
    linkPreviews: _linkPreviews,
    hiddenLinks: _hiddenLinks,
    hiddenThings: _hiddenThings,
    ...rest
  } = note;
  return { ...rest, title: '', bodyHtml: '', hasLinks: false, items: [], attachments: [] };
}

function toStoredQuery(name: SmallQuery, data: unknown): unknown {
  if (name !== 'session' || !data || typeof data !== 'object') return data;
  const s = data as { session?: Record<string, unknown>; user?: unknown };
  return { ...s, session: s.session ? { ...s.session, token: '' } : s.session };
}

/**
 * Paint the account's last known state into the cache (before the first
 * render). Returns the notes as they are on disk, which `startPersistence`
 * takes as its starting point so it rewrites only what differs.
 */
export async function hydrateQueries(qc: QueryClient, db: AccountDb): Promise<FullNote[]> {
  const [notes, notesAt, ...small] = await Promise.all([
    db.notes.values<FullNote>(),
    db.kv.get<number>(NOTES_AT),
    ...SMALL_QUERIES.map((name) => db.kv.get<StoredQuery>(`q:${name}`)),
  ]);
  SMALL_QUERIES.forEach((name, i) => {
    const stored = small[i] as StoredQuery | undefined;
    // Something fresher (fetched while this was reading) wins.
    if (!stored || qc.getQueryData([name]) !== undefined) return;
    qc.setQueryData([name], stored.data, { updatedAt: 0 });
  });
  // Hydrated as stale (updatedAt 0) whatever its age: the local copy is what
  // the page shows until the server answers, never a reason to skip asking —
  // a reload right after a write may have outrun the throttled mirror.
  if (typeof notesAt === 'number' && qc.getQueryData(NOTES_KEY) === undefined) {
    qc.setQueryData(NOTES_KEY, notes, { updatedAt: 0 });
  }
  return notes;
}

type Write = Mutation<unknown, Error, unknown, unknown>;
type StoredWrite = DehydratedState['mutations'][number] & { at: string };

/** Where a write is stored: in the order the writes were made. */
const storedAt = new WeakMap<Write, string>();
const recordKey = (submittedAt: number, nth: number, page: string) =>
  `${OUTBOX}${submittedAt}:${String(nth).padStart(9, '0')}:${page}`;

function recordOf(m: Write): string {
  const at = storedAt.get(m) ?? recordKey(m.state.submittedAt, m.mutationId, PAGE);
  storedAt.set(m, at);
  return at;
}

/** The page that made a write. */
const pageOf = ({ at }: StoredWrite) => at.slice(at.lastIndexOf(':') + 1);

/** Persisted shape of a mutation: as dehydrate() writes it, always resumable. */
const toStoredWrite = (m: Write): StoredWrite => ({
  at: recordOf(m),
  mutationKey: m.options.mutationKey,
  state: { ...m.state, isPaused: true, failureReason: null, error: null },
  ...(m.options.scope ? { scope: m.options.scope } : {}),
});

/** The writes this page still has to deliver. */
export const pendingWrites = (qc: QueryClient): Write[] =>
  qc
    .getMutationCache()
    .getAll()
    .filter((m) => m.state.status === 'pending' && OUTBOX_KEYS.has(keyOf(m.options.mutationKey)));

/**
 * The outbox written by builds before per-account storage: one idb-keyval
 * entry with no account on it. It is adopted once by whoever is signed in —
 * the only account that can have written it on a single-user browser, and a
 * write it does not own fails on the server's access check.
 */
async function takeLegacyOutbox(): Promise<DehydratedState['mutations']> {
  try {
    const raw = await legacyGet<string>('openkeep-outbox');
    if (!raw) return [];
    await legacyDel('openkeep-outbox');
    const parsed = JSON.parse(raw) as {
      timestamp?: number;
      clientState?: DehydratedState;
    };
    if (!parsed.timestamp || Date.now() - parsed.timestamp > 24 * 3600 * 1000) return [];
    return (parsed.clientState?.mutations ?? []).filter((m) =>
      OUTBOX_KEYS.has(keyOf(m.mutationKey as readonly unknown[] | undefined)),
    );
  } catch {
    return [];
  }
}

/** Goes up each time this page takes over from one that was still open when it started. */
export const useTakeovers = create(() => ({ count: 0 }));

/**
 * Put the account's pending writes back in the mutation cache: those of the
 * pages that are gone. A page still open in another tab sends its own, and what
 * it leaves is taken over when it goes.
 */
export async function restoreOutbox(qc: QueryClient, db: AccountDb): Promise<number> {
  const earlier = [
    ...(await takeLegacyOutbox()),
    ...((await db.kv.get<DehydratedState['mutations']>(OUTBOX_LIST)) ?? []),
  ].map((m, i): StoredWrite => ({ ...m, at: recordKey(m.state.submittedAt, i, 'earlier') }));
  await db.kv.setMany(earlier.map((m) => [m.at, m]));
  await db.kv.del(OUTBOX_LIST);

  const take = async (pages: ReadonlySet<string>) => {
    // Read once they are this page's: until then another may still send them.
    const stored = (await db.kv.values<StoredWrite>(OUTBOX)).filter((m) => pages.has(pageOf(m)));
    const cache = qc.getMutationCache();
    const own = pendingWrites(qc);
    const before = new Set(cache.getAll());
    hydrate(qc, { mutations: stored.map(({ at: _at, ...m }) => m), queries: [] });
    const restored = cache.getAll().filter((m) => !before.has(m));
    restored.forEach((m, i) => void storedAt.set(m, stored[i]!.at));
    // The queue is in the order of the cache: those of the other page go in
    // among this one's by the time they were made at.
    if (own.length > 0) {
      const madeAt = (m: Write) => m.state.submittedAt;
      for (const m of [...restored, ...own].sort((a, b) => madeAt(a) - madeAt(b))) {
        cache.remove(m);
        cache.add(m);
      }
    }
    return stored.length;
  };
  const gone = new Set<string>();
  await Promise.all(
    [...new Set((await db.kv.values<StoredWrite>(OUTBOX)).map(pageOf))].map(async (page) => {
      if (await takeOver(page)) return gone.add(page);
      void takeOver(page, { wait: true })
        .then(() => take(new Set([page])))
        .then(() => {
          qc.setQueryData<FullNote[]>(NOTES_KEY, (old) => old && applyNotesOverlays(old, qc));
          useTakeovers.setState(({ count }) => ({ count: count + 1 }));
          // Offline too, unlike the client's own: that is what gives them their
          // place in the queue, ahead of what is written here from now on.
          return qc.getMutationCache().resumePausedMutations();
        })
        .catch((err: unknown) => console.warn('writes of a closed page left for later', err));
    }),
  );
  return take(gone);
}

export interface Persistence {
  /** Write whatever is pending now. */
  flush(): Promise<void>;
  /** Flush, then stop listening. */
  stop(): Promise<void>;
}

/**
 * Mirror the cache to the account's database from now on: corpus diffs, the
 * small queries and the outbox, throttled, plus a flush when the page hides.
 */
export function startPersistence(
  qc: QueryClient,
  db: AccountDb,
  opts: {
    throttleMs?: number;
    onError?: (err: unknown) => void;
    /** The notes on disk right now (what `hydrateQueries` returned). */
    onDisk?: FullNote[];
  } = {},
): Persistence {
  const throttleMs = opts.throttleMs ?? 250;
  const onError = opts.onError ?? ((err) => console.warn('local persistence failed', err));
  // What the disk holds, by reference: the notes as hydrated (or as last
  // written). A note object the cache has not replaced since needs no write;
  // a record the cache no longer has is deleted.
  const written = new Map<string, FullNote>((opts.onDisk ?? []).map((n) => [n.id, n]));
  let writtenAt = -1;
  const dirtySmall = new Set<SmallQuery>();
  let notesDirty = false;
  /** Writes made, answered or refused since they were last stored. */
  const dirtyWrites = new Set<Write>();
  let outboxQueued = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();
  let stopped = false;

  const writeNow = async () => {
    const small = [...dirtySmall];
    dirtySmall.clear();
    const doNotes = notesDirty;
    notesDirty = false;
    const writes = [...dirtyWrites];
    dirtyWrites.clear();
    const pending = new Set(pendingWrites(qc));

    const kvEntries: [string, unknown][] = [];
    for (const name of small) {
      const state = qc.getQueryState([name]);
      if (state?.data === undefined) continue;
      kvEntries.push([
        `q:${name}`,
        { data: toStoredQuery(name, state.data), updatedAt: state.dataUpdatedAt },
      ]);
    }
    for (const m of writes) if (pending.has(m)) kvEntries.push([recordOf(m), toStoredWrite(m)]);
    const settled = writes.filter((m) => !pending.has(m)).flatMap((m) => storedAt.get(m) ?? []);

    let puts: [string, unknown][] = [];
    let gone: string[] = [];
    let next: Map<string, FullNote> | null = null;
    const state = qc.getQueryState<FullNote[]>(NOTES_KEY);
    if (doNotes && state?.data) {
      next = new Map(state.data.map((n) => [n.id, n]));
      puts = state.data
        .filter((n) => written.get(n.id) !== n)
        .map((n) => [n.id, toStoredNote(n)] as [string, unknown]);
      gone = [...written.keys()].filter((id) => !next?.has(id));
      if (state.dataUpdatedAt !== writtenAt) kvEntries.push([NOTES_AT, state.dataUpdatedAt]);
    }

    await Promise.all([
      db.kv.setMany(kvEntries),
      db.kv.delMany(settled),
      db.notes.setMany(puts),
      db.notes.delMany(gone),
    ]).catch((err: unknown) => {
      for (const m of writes) dirtyWrites.add(m);
      throw err;
    });
    if (next && state) {
      written.clear();
      for (const [id, n] of next) written.set(id, n);
      writtenAt = state.dataUpdatedAt;
    }
  };

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    chain = chain.then(writeNow).catch(onError);
    return chain;
  };

  const schedule = () => {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, throttleMs);
  };

  const unsubQueries = qc.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' && event.type !== 'added' && event.type !== 'removed') return;
    const [head, ...rest] = event.query.queryKey as unknown[];
    if (rest.length > 0) return;
    if (head === 'notes') {
      notesDirty = true;
      schedule();
    } else if (SMALL_QUERIES.includes(head as SmallQuery)) {
      dirtySmall.add(head as SmallQuery);
      schedule();
    }
  });
  const unsubMutations = qc.getMutationCache().subscribe((event) => {
    if (!event.mutation || !OUTBOX_KEYS.has(keyOf(event.mutation.options.mutationKey))) return;
    dirtyWrites.add(event.mutation);
    // Unthrottled (batched to one write per tick): the outbox is small, a
    // write the user just made must be on disk before a reload can outrun it,
    // and one that just settled must leave before a reload replays it twice.
    // The corpus diff goes along, so the optimistic state matches the outbox.
    notesDirty = true;
    if (!stopped && !outboxQueued) {
      outboxQueued = true;
      queueMicrotask(() => {
        outboxQueued = false;
        void flush();
      });
    }
  });
  const onHide = () => {
    if (document.visibilityState === 'hidden') void flush();
  };
  const onPageHide = () => void flush();
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onHide);
  }

  // Whatever is in the cache right now (a session fetched before this started,
  // an outbox just restored) is written once.
  notesDirty = true;
  for (const m of pendingWrites(qc)) dirtyWrites.add(m);
  for (const name of SMALL_QUERIES) dirtySmall.add(name);
  schedule();

  return {
    flush,
    stop: async () => {
      stopped = true;
      unsubQueries();
      unsubMutations();
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onPageHide);
        document.removeEventListener('visibilitychange', onHide);
      }
      await flush();
    },
  };
}
