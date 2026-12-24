// @vitest-environment happy-dom
import type { FullNote } from '@openkeep/shared';
import { MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AccountDb, memoryAccountDb } from './local-db.js';
import {
  hydrateQueries,
  pendingWrites,
  restoreOutbox,
  startPersistence,
  toStoredNote,
  useTakeovers,
} from './local-persist.js';
import { registerNotesOverlay } from './notes-overlay.js';
import { takeOver } from './page.js';

vi.mock('./page.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  takeOver: vi.fn(async () => true),
}));

const note = (id: string, over: Partial<FullNote> = {}): FullNote => ({
  id,
  type: 'text',
  title: `title ${id}`,
  bodyHtml: `<p>body ${id}</p>`,
  hasLinks: false,
  items: [],
  labelIds: [],
  attachments: [],
  reminder: null,
  collaborators: [],
  role: 'owner',
  pinned: false,
  archived: false,
  isTemplate: false,
  locked: false,
  color: 'default',
  background: 'none',
  position: 'a0',
  trashedAt: null,
  createdAt: '2026-12-19T00:00:00.000Z',
  updatedAt: '2026-12-19T00:00:00.000Z',
  ...over,
});

/** The pending writes on the disk. */
const outbox = (db: AccountDb) => db.kv.values<{ state: { isPaused: boolean } }>('outbox:');

describe('local persistence', () => {
  let qc: QueryClient;
  beforeEach(() => {
    qc = new QueryClient();
  });
  afterEach(() => {
    qc.clear();
    vi.restoreAllMocks();
    vi.mocked(takeOver).mockReset();
  });

  it('writes the corpus one note per record and only what changed', async () => {
    const db = memoryAccountDb('u1');
    const setMany = vi.spyOn(db.notes, 'setMany');
    qc.setQueryData(['notes'], [note('a'), note('b')]);
    const p = startPersistence(qc, db, { throttleMs: 0 });
    await p.flush();
    expect((await db.notes.values<FullNote>()).map((n) => n.id).sort()).toEqual(['a', 'b']);

    setMany.mockClear();
    qc.setQueryData<FullNote[]>(['notes'], (old) =>
      old?.map((n) => (n.id === 'b' ? { ...n, title: 'changed' } : n)),
    );
    await p.flush();
    const written = setMany.mock.calls.flatMap(([entries]) => entries.map(([k]) => k));
    expect(written).toEqual(['b']);
    expect((await db.notes.get<FullNote>('b'))?.title).toBe('changed');
    await p.stop();
  });

  it('deletes a note that left the corpus', async () => {
    const db = memoryAccountDb('u1');
    qc.setQueryData(['notes'], [note('a'), note('b')]);
    const p = startPersistence(qc, db, { throttleMs: 0 });
    await p.flush();
    qc.setQueryData<FullNote[]>(['notes'], (old) => old?.filter((n) => n.id !== 'a'));
    await p.flush();
    expect((await db.notes.values<FullNote>()).map((n) => n.id)).toEqual(['b']);
    await p.stop();
  });

  it('never stores the content of a protected note, even while revealed', async () => {
    const db = memoryAccountDb('u1');
    const secret = note('s', {
      locked: true,
      title: 'bank pin',
      bodyHtml: '<p>1234</p>',
      hasLinks: true,
      items: [{ id: 'i', text: 'x', html: '', checked: false, indent: 0, position: 'a0' }],
    });
    qc.setQueryData(['notes'], [secret]);
    const p = startPersistence(qc, db, { throttleMs: 0 });
    await p.flush();
    const stored = await db.notes.get<FullNote>('s');
    expect(stored).toMatchObject({ title: '', bodyHtml: '', hasLinks: false, items: [] });
    expect(JSON.stringify(stored)).not.toContain('1234');
    expect(toStoredNote(note('x')).title).toBe('title x');
    await p.stop();
  });

  it('keeps the owner’s Takeout sharees through the local copy, but not on a protected note', async () => {
    const db = memoryAccountDb('u1');
    const keepSharees = [{ email: 'ana@example.com', type: 'USER' }];
    qc.setQueryData(
      ['notes'],
      [note('shared', { keepSharees }), note('locked', { locked: true, keepSharees })],
    );
    const p = startPersistence(qc, db, { throttleMs: 0 });
    await p.stop();
    expect((await db.notes.get<FullNote>('shared'))?.keepSharees).toEqual(keepSharees);
    expect(JSON.stringify(await db.notes.get<FullNote>('locked'))).not.toContain('ana@');

    // Back from the local copy (an offline boot), and under a queued write.
    const fresh = new QueryClient();
    await hydrateQueries(fresh, db);
    const restored = fresh.getQueryData<FullNote[]>(['notes'])?.find((n) => n.id === 'shared');
    expect(restored?.keepSharees).toEqual(keepSharees);
  });

  it('keeps who is signed in but not the session token', async () => {
    const db = memoryAccountDb('u1');
    qc.setQueryData(['session'], {
      session: { id: 's1', token: 'secret-token', userId: 'u1' },
      user: { id: 'u1', email: 'a@b.c' },
    });
    const p = startPersistence(qc, db, { throttleMs: 0 });
    await p.flush();
    const stored = await db.kv.get<{ data: unknown }>('q:session');
    expect(JSON.stringify(stored)).not.toContain('secret-token');
    expect(stored?.data).toMatchObject({ user: { id: 'u1' } });
    await p.stop();
  });

  it('hydrates a fresh client, stale so the server is still asked', async () => {
    const db = memoryAccountDb('u1');
    qc.setQueryData(['notes'], [note('a')]);
    qc.setQueryData(['labels'], [{ id: 'l1', name: 'Work' }]);
    const p = startPersistence(qc, db, { throttleMs: 0 });
    await p.stop();

    const fresh = new QueryClient();
    await hydrateQueries(fresh, db);
    expect(fresh.getQueryData<FullNote[]>(['notes'])?.map((n) => n.id)).toEqual(['a']);
    expect(fresh.getQueryData(['labels'])).toEqual([{ id: 'l1', name: 'Work' }]);
    expect(fresh.getQueryState(['notes'])?.dataUpdatedAt).toBe(0);
  });

  it('does not hydrate a corpus over one already fetched', async () => {
    const db = memoryAccountDb('u1');
    await db.notes.set('old', note('old'));
    await db.kv.set('notes:updatedAt', 1);
    qc.setQueryData(['notes'], [note('new')]);
    await hydrateQueries(qc, db);
    expect(qc.getQueryData<FullNote[]>(['notes'])?.map((n) => n.id)).toEqual(['new']);
  });

  it('persists pending outbox writes (paused or in flight) and resumes them after a restart', async () => {
    const db = memoryAccountDb('u1');
    let release: () => void = () => undefined;
    qc.setMutationDefaults(['notes', 'patchState'], {
      mutationFn: () => new Promise<void>((r) => (release = r)),
    });
    const observer = new MutationObserver<unknown, Error, unknown>(qc, {
      mutationKey: ['notes', 'patchState'],
    });
    void observer.mutate({ id: 'a', patch: { archived: true } }).catch(() => undefined);
    // An unkeyed mutation is not outbox material.
    void new MutationObserver(qc, { mutationFn: () => new Promise(() => undefined) })
      .mutate(undefined)
      .catch(() => undefined);
    await vi.waitFor(() => expect(pendingWrites(qc)).toHaveLength(1));

    const p = startPersistence(qc, db, { throttleMs: 0 });
    await p.flush();
    // The browser closes here, mid-request: what is on disk is what survives.
    const onDisk = await outbox(db);
    expect(onDisk[0]?.state.isPaused).toBe(true);
    release();
    await p.stop();

    const restartedDb = memoryAccountDb('u1');
    await restartedDb.kv.set('outbox:1', onDisk[0]);
    const restarted = new QueryClient();
    const sent: unknown[] = [];
    restarted.setMutationDefaults(['notes', 'patchState'], {
      mutationFn: async (vars: unknown) => {
        sent.push(vars);
      },
    });
    expect(await restoreOutbox(restarted, restartedDb)).toBe(1);
    await restarted.resumePausedMutations();
    expect(sent).toEqual([{ id: 'a', patch: { archived: true } }]);
  });

  it('drops a write from the stored outbox as soon as it settles', async () => {
    const db = memoryAccountDb('u1');
    let fail: (e: Error) => void = () => undefined;
    qc.setMutationDefaults(['notes', 'trash'], {
      mutationFn: () => new Promise((_, reject) => (fail = reject)),
      retry: false,
    });
    const p = startPersistence(qc, db, { throttleMs: 10_000 });
    void new MutationObserver<unknown, Error, unknown>(qc, { mutationKey: ['notes', 'trash'] })
      .mutate('a')
      .catch(() => undefined);
    await p.flush();
    expect(await outbox(db)).toHaveLength(1);
    fail(new Error('refused'));
    // No throttle wait: a settled write leaves the stored outbox right away.
    await vi.waitFor(async () => expect(await outbox(db)).toHaveLength(0));
    await p.stop();
  });

  it('keeps the writes of every tab, and a new page sends them in the order they were made', async () => {
    const db = memoryAccountDb('u1');
    const offline = {
      networkMode: 'offlineFirst',
      mutationFn: () => new Promise(() => {}),
    } as const;
    const change = async (tab: QueryClient, id: string) => {
      void new MutationObserver<unknown, Error, unknown>(tab, { mutationKey: ['notes', 'trash'] })
        .mutate(id)
        .catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 5));
    };
    const other = new QueryClient();
    const tabs = [qc, other].map((tab) => {
      tab.setMutationDefaults(['notes', 'trash'], offline);
      return startPersistence(tab, db, { throttleMs: 0 });
    });
    await change(qc, 'a');
    await change(other, 'b');
    await change(qc, 'c');
    for (const p of tabs) await p.stop();

    const next = new QueryClient();
    const sent: unknown[] = [];
    next.setMutationDefaults(['notes', 'trash'], { mutationFn: async (id) => void sent.push(id) });
    await restoreOutbox(next, db);
    const p = startPersistence(next, db, { throttleMs: 0 });
    await next.resumePausedMutations();
    expect(sent).toEqual(['a', 'b', 'c']);
    // Each is off the disk once it is delivered, whoever had made it.
    await vi.waitFor(async () => expect(await outbox(db)).toEqual([]));
    await p.stop();
  });

  it('leaves those of a tab that is open to it, and takes over what it left when it closes', async () => {
    const db = memoryAccountDb('u1');
    const state = { status: 'pending', isPaused: true, submittedAt: 1 };
    const store = (at: string, id: string) => {
      const write = { at, mutationKey: ['notes', 'trash'], state: { ...state, variables: id } };
      return db.kv.set(at, write);
    };
    await store('outbox:1:000000001:closed', 'a');
    await store('outbox:2:000000001:open', 'b');
    await store('outbox:3:000000002:open', 'c');
    let close = () => {};
    vi.mocked(takeOver).mockImplementation((page, { wait = false } = {}) =>
      wait
        ? new Promise((resolve) => {
            close = () => resolve(true);
          })
        : Promise.resolve(page !== 'open'),
    );
    const sent: unknown[] = [];
    qc.setMutationDefaults(['notes', 'trash'], { mutationFn: async (id) => void sent.push(id) });
    qc.setQueryData(['notes'], [note('c')]);
    registerNotesOverlay((list) =>
      pendingWrites(qc).some((m) => m.state.variables === 'c') ? [] : list,
    );

    expect(await restoreOutbox(qc, db)).toBe(1);
    const p = startPersistence(qc, db, { throttleMs: 0 });
    await qc.resumePausedMutations();
    expect(sent).toEqual(['a']);
    await db.kv.del('outbox:2:000000001:open');
    close();
    await vi.waitFor(() => expect(sent).toEqual(['a', 'c']));
    // On this board, too.
    expect(qc.getQueryData(['notes'])).toEqual([]);
    await vi.waitFor(async () => expect(await outbox(db)).toEqual([]));
    await p.stop();
  });

  it('puts what a tab left when it was closed among what was done here, by its time', async () => {
    const db = memoryAccountDb('u1');
    const mutationKey = ['notes', 'patchState'];
    const sent: unknown[] = [];
    qc.setMutationDefaults(mutationKey, { mutationFn: async (vars) => sent.push(vars) });
    let close = () => {};
    vi.mocked(takeOver).mockImplementation(
      (_, { wait = false } = {}) =>
        new Promise((resolve) => {
          if (wait) close = () => resolve(true);
          else resolve(false);
        }),
    );
    onlineManager.setOnline(false);
    try {
      const mine = [1, 3].map((n) =>
        new MutationObserver<unknown, Error, unknown>(qc, { mutationKey }).mutate(`mine ${n}`),
      );
      await vi.waitFor(() => expect(pendingWrites(qc)).toHaveLength(2));
      pendingWrites(qc).forEach(
        (m, i) => void Object.assign(m.state, { submittedAt: [10, 30][i] }),
      );
      const at = 'outbox:20:000000001:another tab';
      const state = { status: 'pending', isPaused: true, submittedAt: 20, variables: 'theirs 2' };
      await db.kv.set(at, { at, mutationKey, state });
      await restoreOutbox(qc, db);
      expect(pendingWrites(qc)).toHaveLength(2);
      const before = useTakeovers.getState().count;
      close();
      await vi.waitFor(() => expect(useTakeovers.getState().count).toBe(before + 1));
      const all = ['mine 1', 'theirs 2', 'mine 3'];
      expect(pendingWrites(qc).map((m) => m.state.variables)).toEqual(all);
      onlineManager.setOnline(true);
      await qc.resumePausedMutations();
      await Promise.all(mine);
      expect(sent).toEqual(all);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('takes over the one list earlier versions kept them in', async () => {
    const db = memoryAccountDb('u1');
    const state = { status: 'pending', isPaused: true, submittedAt: 1 };
    const write = (id: string) => ({
      mutationKey: ['notes', 'trash'],
      state: { ...state, variables: id },
    });
    await db.kv.set('outbox', [write('a'), write('b')]);
    expect(await restoreOutbox(qc, db)).toBe(2);
    expect(pendingWrites(qc).map((m) => m.state.variables)).toEqual(['a', 'b']);
    expect(await db.kv.get('outbox')).toBeUndefined();
    expect(await outbox(db)).toHaveLength(2);
  });

  it('writes a new outbox entry and its optimistic note at once, not after the throttle', async () => {
    const db = memoryAccountDb('u1');
    qc.setQueryData(['notes'], [note('a')]);
    qc.setMutationDefaults(['notes', 'patchState'], {
      mutationFn: () => new Promise(() => undefined),
      onMutate: (vars: { id: string; patch: Partial<FullNote> }) =>
        qc.setQueryData<FullNote[]>(['notes'], (old) =>
          old?.map((n) => (n.id === vars.id ? { ...n, ...vars.patch } : n)),
        ),
    });
    const p = startPersistence(qc, db, { throttleMs: 60_000 });
    await p.flush();
    void new MutationObserver<unknown, Error, unknown>(qc, { mutationKey: ['notes', 'patchState'] })
      .mutate({ id: 'a', patch: { archived: true } })
      .catch(() => undefined);
    // A minute of throttle, and still on disk right away.
    await vi.waitFor(async () => {
      expect(await outbox(db)).toHaveLength(1);
      expect((await db.notes.get<FullNote>('a'))?.archived).toBe(true);
    });
    await p.stop();
  });
});
