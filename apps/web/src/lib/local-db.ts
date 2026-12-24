/**
 * The browser-side database of ONE account (DECISIONS #63): its corpus, the
 * small queries the shell boots from, the write outbox and the media waiting
 * to upload. One IndexedDB database per account, named after the user id, so
 * wiping an account is deleting one database and nothing of one account can be
 * read through another's handle.
 *
 * Deliberately not idb-keyval: deleting a database waits for every open
 * connection to close, and a store that never closes its connection (and never
 * listens for `versionchange`) leaves a logout's wipe pending until the page
 * unloads. This wrapper closes its own connection first and yields to a delete
 * coming from another tab.
 */

export type StoreName = 'kv' | 'notes' | 'media';
const STORES: readonly StoreName[] = ['kv', 'notes', 'media'];

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  setMany(entries: [string, unknown][]): Promise<void>;
  del(key: string): Promise<void>;
  delMany(keys: string[]): Promise<void>;
  /** Every record, or those whose key starts with `prefix`, in the order of their keys. */
  values<T>(prefix?: string): Promise<T[]>;
  clear(): Promise<void>;
}

export interface AccountDb {
  readonly userId: string;
  readonly kv: KeyValueStore;
  readonly notes: KeyValueStore;
  readonly media: KeyValueStore;
  /** Close the connection (the handle reopens on the next call). */
  close(): void;
}

export const DB_PREFIX = 'openkeep-account-';
export const dbNameFor = (userId: string) => `${DB_PREFIX}${userId}`;

const promisify = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error ?? new DOMException('aborted', 'AbortError'));
  });

function openIdb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      for (const store of STORES) {
        if (!req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab (or our own wipe) wants it gone: step aside.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new DOMException('blocked', 'InvalidStateError'));
  });
}

function idbAccountDb(userId: string): AccountDb {
  let handle: Promise<IDBDatabase> | null = null;
  const db = () => {
    handle ??= openIdb(dbNameFor(userId)).catch((err: unknown) => {
      handle = null;
      throw err;
    });
    return handle;
  };
  const store = (name: StoreName): KeyValueStore => {
    const run = async <T>(
      mode: IDBTransactionMode,
      fn: (s: IDBObjectStore) => IDBRequest<T> | undefined,
    ): Promise<T | undefined> => {
      let conn = await db();
      let tx: IDBTransaction;
      try {
        tx = conn.transaction(name, mode);
      } catch {
        // The connection was closed under us (versionchange): reopen once.
        handle = null;
        conn = await db();
        tx = conn.transaction(name, mode);
      }
      const req = fn(tx.objectStore(name));
      // Left to auto-commit, a transaction waits for the page to handle its
      // requests' events; one the page does not live to handle (a reload right
      // after a click) is aborted, and the write is lost.
      if (mode === 'readwrite') tx.commit();
      const [result] = await Promise.all([req ? promisify(req) : undefined, done(tx)]);
      return result;
    };
    return {
      get: <T>(key: string) => run('readonly', (s) => s.get(key) as IDBRequest<T>),
      set: async (key, value) => {
        await run('readwrite', (s) => s.put(value, key));
      },
      setMany: async (entries) => {
        if (entries.length === 0) return;
        await run('readwrite', (s) => {
          for (const [k, v] of entries) s.put(v, k);
          return undefined;
        });
      },
      del: async (key) => {
        await run('readwrite', (s) => s.delete(key));
      },
      delMany: async (keys) => {
        if (keys.length === 0) return;
        await run('readwrite', (s) => {
          for (const k of keys) s.delete(k);
          return undefined;
        });
      },
      values: async <T>(prefix?: string) => {
        const range = prefix ? IDBKeyRange.bound(prefix, `${prefix}\uffff`) : undefined;
        return (await run('readonly', (s) => s.getAll(range) as IDBRequest<T[]>)) ?? [];
      },
      clear: async () => {
        await run('readwrite', (s) => s.clear());
      },
    };
  };
  return {
    userId,
    kv: store('kv'),
    notes: store('notes'),
    media: store('media'),
    close: () => {
      const h = handle;
      handle = null;
      void h?.then((d) => d.close()).catch(() => undefined);
    },
  };
}

/**
 * In-memory stand-in with the same contract (unit tests, and browsers without
 * IndexedDB). Values are kept as given — copied one level deep so a caller
 * mutating its object afterwards does not change what is "stored" — because a
 * structured clone would turn a test environment's Blob into a plain object.
 */
export function memoryAccountDb(userId: string): AccountDb {
  const copy = (v: unknown) =>
    v && typeof v === 'object' && !(v instanceof Blob)
      ? Array.isArray(v)
        ? [...v]
        : { ...(v as object) }
      : v;
  const make = (): KeyValueStore => {
    const map = new Map<string, unknown>();
    return {
      get: async <T>(key: string) => copy(map.get(key)) as T | undefined,
      set: async (key, value) => {
        map.set(key, copy(value));
      },
      setMany: async (entries) => {
        for (const [k, v] of entries) map.set(k, copy(v));
      },
      del: async (key) => {
        map.delete(key);
      },
      delMany: async (keys) => {
        for (const k of keys) map.delete(k);
      },
      values: async <T>(prefix = '') =>
        [...map]
          .filter(([key]) => key.startsWith(prefix))
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([, value]) => copy(value)) as T[],
      clear: async () => map.clear(),
    };
  };
  return { userId, kv: make(), notes: make(), media: make(), close: () => undefined };
}

type Factory = (userId: string) => AccountDb;
let factory: Factory = (userId) =>
  typeof indexedDB === 'undefined' ? memoryAccountDb(userId) : idbAccountDb(userId);
const open = new Map<string, AccountDb>();

/** The (cached) database of one account. */
export function accountDb(userId: string): AccountDb {
  let db = open.get(userId);
  if (!db) {
    db = factory(userId);
    open.set(userId, db);
  }
  return db;
}

/** Tests: swap the backend (and forget every cached handle). */
export function setAccountDbFactory(next: Factory | null) {
  for (const db of open.values()) db.close();
  open.clear();
  factory =
    next ??
    ((userId) =>
      typeof indexedDB === 'undefined' ? memoryAccountDb(userId) : idbAccountDb(userId));
}

function deleteIdb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    // A failed delete must not wedge a logout; the stores were cleared first.
    req.onerror = () => resolve();
    // Other tabs close on `versionchange`; if one cannot, the delete finishes
    // when it goes away, and the contents are already gone (cleared below).
    req.onblocked = () => resolve();
  });
}

/**
 * Delete an account's database. Its stores are cleared first, so even a
 * delete that another tab keeps blocked leaves nothing readable behind.
 */
export async function deleteAccountDb(userId: string): Promise<void> {
  const db = open.get(userId) ?? factory(userId);
  await Promise.all([db.kv.clear(), db.notes.clear(), db.media.clear()]).catch(() => undefined);
  db.close();
  open.delete(userId);
  if (typeof indexedDB !== 'undefined') await deleteIdb(dbNameFor(userId));
}

/** Every account database this browser holds, where the browser can list them. */
export async function listAccountDbs(): Promise<string[]> {
  if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') return [];
  try {
    const all = await indexedDB.databases();
    return all
      .map((d) => d.name ?? '')
      .filter((n) => n.startsWith(DB_PREFIX))
      .map((n) => n.slice(DB_PREFIX.length));
  } catch {
    return [];
  }
}
