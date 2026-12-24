// @vitest-environment happy-dom
import type { FullNote } from '@openkeep/shared';
import { MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAllDrafts,
  listUnmadeIds,
  markRefusedRow,
  saveNoteDraftFields,
  saveNoteDraftItems,
  saveUnmade,
} from './drafts.js';
import {
  activateAccount,
  activeAccountId,
  bootLocalAccount,
  hasUnsyncedChanges,
  readAccountPointer,
  resetLocalAccountForTests,
  resolveSession,
  wipeLocalData,
} from './local-account.js';
import { type AccountDb, accountDb, memoryAccountDb, setAccountDbFactory } from './local-db.js';
import { enqueueDrawing, stopMediaOutbox } from './media-outbox.js';

/**
 * One account's data per browser (DECISIONS #63): what is restored for the
 * same account, and what is gone before another one can see it.
 */

const note = (id: string, title: string): FullNote => ({
  id,
  type: 'text',
  title,
  bodyHtml: '',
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
});

const composing = {
  note: {
    id: 'c1',
    type: 'text' as const,
    title: 'composing',
    bodyHtml: '',
    items: [],
    pinned: false,
    color: 'default' as const,
    background: 'none' as const,
  },
  labelIds: [],
  reminder: null,
  invites: [],
};

const refused = () => Promise.reject(new TypeError('Failed to fetch'));

describe('local account', () => {
  const dbs = new Map<string, AccountDb>();
  let reload: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    dbs.clear();
    setAccountDbFactory((userId) => {
      let db = dbs.get(userId);
      if (!db) {
        db = memoryAccountDb(userId);
        dbs.set(userId, db);
      }
      return db;
    });
    resetLocalAccountForTests();
    reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload, assign: vi.fn() });
    vi.stubGlobal('fetch', vi.fn(refused));
  });
  afterEach(() => {
    stopMediaOutbox();
    onlineManager.setOnline(true);
    setAccountDbFactory(null);
    vi.unstubAllGlobals();
  });

  it('remembers the account and boots its corpus offline', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['notes'], [note('n1', 'Mine')]);
    await activateAccount(qc, 'alice');
    expect(readAccountPointer()).toBe('alice');
    expect(activeAccountId()).toBe('alice');
    await wipeLocalDataless(qc);

    resetLocalAccountForTests();
    const next = new QueryClient();
    await bootLocalAccount(next);
    expect(next.getQueryData<FullNote[]>(['notes'])?.map((n) => n.title)).toEqual(['Mine']);
  });

  it('offline, the last confirmed session stands in; online, the server decides', async () => {
    const qc = new QueryClient();
    const cached = { user: { id: 'alice' }, session: { id: 's' } };
    qc.setQueryData(['session'], cached);
    onlineManager.setOnline(false);
    expect(await resolveSession(qc)).toEqual(cached);
  });

  it('with the server out of reach it stands in too, however long the request hangs', async () => {
    const cached = { user: { id: 'alice' }, session: { id: 's' } };
    const boot = () => {
      const qc = new QueryClient();
      qc.setQueryData(['session'], cached);
      return resolveSession(qc);
    };
    vi.useFakeTimers();
    try {
      expect(await boot()).toEqual(cached);
      // The page is offline, so what it has queued stays queued.
      expect(onlineManager.isOnline()).toBe(false);

      onlineManager.setOnline(true);
      vi.stubGlobal(
        'fetch',
        vi.fn((_url: unknown, init?: RequestInit) =>
          init?.method === 'HEAD' ? refused() : new Promise(() => undefined),
        ),
      );
      const session = boot();
      await vi.advanceTimersByTimeAsync(5000);
      expect(await session).toEqual(cached);
      expect(onlineManager.isOnline()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not doubt a server that has answered', async () => {
    const answer = { user: { id: 'alice' }, session: { id: 's' } };
    const fetched = vi.fn(async () => new Response(JSON.stringify(answer)));
    vi.stubGlobal('fetch', fetched);
    const qc = new QueryClient();
    qc.setQueryData(['session'], answer);
    vi.useFakeTimers();
    try {
      expect(await resolveSession(qc)).toEqual(answer);
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetched).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('restores and resumes the outbox only for the same account', async () => {
    const qc = new QueryClient();
    await activateAccount(qc, 'alice');
    qc.setMutationDefaults(['notes', 'patchState'], {
      mutationFn: () => new Promise(() => undefined),
    });
    void new MutationObserver<unknown, Error, unknown>(qc, { mutationKey: ['notes', 'patchState'] })
      .mutate({ id: 'n1', patch: { pinned: true } })
      .catch(() => undefined);
    await vi.waitFor(async () =>
      expect(await accountDb('alice').kv.values('outbox:')).toHaveLength(1),
    );

    resetLocalAccountForTests();
    const sent: unknown[] = [];
    const restarted = new QueryClient();
    restarted.setMutationDefaults(['notes', 'patchState'], {
      mutationFn: async (v: unknown) => {
        sent.push(v);
      },
    });
    await activateAccount(restarted, 'alice');
    await vi.waitFor(() => expect(sent).toEqual([{ id: 'n1', patch: { pinned: true } }]));
  });

  it('has what is still to be sent on its note before the shell shows', async () => {
    localStorage.clear();
    const first = new QueryClient();
    first.setQueryData(['notes'], [note('n1', 'Mine')]);
    await activateAccount(first, 'alice');
    onlineManager.setOnline(false);
    const file = new File(['png'], 'drawing.png', { type: 'image/png' });
    const drawing = { version: 1, width: 9, height: 9, background: 'none', strokes: [] } as const;
    await enqueueDrawing(first, {
      noteId: 'n1',
      id: 'd1',
      file,
      size: { width: 9, height: 9 },
      drawing: { ...drawing, strokes: [], photoAttachmentId: null },
    });
    await wipeLocalDataless(first);

    resetLocalAccountForTests();
    stopMediaOutbox();
    const next = new QueryClient();
    await bootLocalAccount(next);
    await activateAccount(next, 'alice');
    const [kept] = next.getQueryData<FullNote[]>(['notes']) ?? [];
    expect(kept?.attachments.map((a) => a.id)).toEqual(['d1']);
  });

  it('two guards racing restore the outbox once', async () => {
    await accountDb('alice').kv.set('outbox', [
      {
        mutationKey: ['notes', 'patchState'],
        state: {
          context: undefined,
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          isPaused: true,
          status: 'pending',
          variables: { id: 'n1', patch: { pinned: true } },
          submittedAt: 1,
        },
      },
    ]);
    localStorage.setItem('openkeep:local-account', 'alice');
    onlineManager.setOnline(false);
    const qc = new QueryClient();
    await Promise.all([activateAccount(qc, 'alice'), activateAccount(qc, 'alice')]);
    expect(qc.getMutationCache().getAll()).toHaveLength(1);
  });

  it('another account wipes everything local and reloads before anything replays', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['notes'], [note('n1', 'Alice secret')]);
    await activateAccount(qc, 'alice');
    await vi.waitFor(async () => expect(await accountDb('alice').notes.values()).toHaveLength(1));
    saveNoteDraftFields('n1', { title: 'Alice draft' });
    localStorage.setItem('openkeep-collapsed-labels', '["alice-label"]');

    resetLocalAccountForTests();
    const bob = new QueryClient();
    const sent: unknown[] = [];
    bob.setMutationDefaults(['notes', 'patchState'], {
      mutationFn: async (v: unknown) => {
        sent.push(v);
      },
    });
    void activateAccount(bob, 'bob');
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(sent).toEqual([]);
    expect(readAccountPointer()).toBeNull();
    expect(await accountDb('alice').notes.values()).toEqual([]);
    expect(JSON.stringify(Object.entries(localStorage))).not.toContain('Alice');
    expect(localStorage.getItem('openkeep-collapsed-labels')).toBeNull();
  });

  it('sign-out removes drafts, the pointer and the stored corpus, outbox and media', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['notes'], [note('n1', 'Alice secret')]);
    await activateAccount(qc, 'alice');
    // The server has not got it, so signing out asks first.
    expect(hasUnsyncedChanges(new QueryClient())).toBe(false);
    saveUnmade(composing);
    expect(hasUnsyncedChanges(new QueryClient())).toBe(true);
    const db = accountDb('alice');
    await db.media.set('m1', { id: 'm1' });
    await wipeLocalData();
    expect(await db.notes.values()).toEqual([]);
    expect(await db.media.values()).toEqual([]);
    expect(await db.kv.values()).toEqual([]);
    expect(readAccountPointer()).toBeNull();
    expect(listUnmadeIds()).toEqual([]);
  });

  it('knows when signing out would lose unsynced work', async () => {
    const qc = new QueryClient();
    expect(hasUnsyncedChanges(qc)).toBe(false);
    // Typed and taken back, and then typed and refused.
    saveNoteDraftFields('n1', { title: 'before' }, { title: 'before' });
    expect(hasUnsyncedChanges(qc)).toBe(false);
    saveNoteDraftFields('n1', { title: 'after' }, { title: 'before' });
    expect(hasUnsyncedChanges(qc)).toBe(true);
    clearAllDrafts();
    const row = { text: 'milk', checked: false, indent: 0 as const, position: 'a0' };
    saveNoteDraftItems('n1', [{ id: 'milk', key: 'milk', ...row }]);
    expect(hasUnsyncedChanges(qc)).toBe(false);
    markRefusedRow('n1', 'milk');
    expect(hasUnsyncedChanges(qc)).toBe(true);
    clearAllDrafts();
    // Nobody misses the reminder of a note that was thrown away.
    saveUnmade({ ...composing, reminder: { remindAt: '', timezone: 'UTC' }, trashed: true });
    expect(hasUnsyncedChanges(qc)).toBe(false);
    void new MutationObserver(qc, { mutationFn: () => new Promise(() => undefined) })
      .mutate(undefined)
      .catch(() => undefined);
    await vi.waitFor(() => expect(hasUnsyncedChanges(qc)).toBe(true));
  });
});

/** Stop the page's persistence the way a reload does, without wiping. */
async function wipeLocalDataless(qc: QueryClient) {
  await new Promise((r) => setTimeout(r, 300));
  qc.clear();
}
