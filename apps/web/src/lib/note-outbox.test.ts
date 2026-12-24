// @vitest-environment happy-dom
import type { FullNote, NoteItem } from '@openkeep/shared';
import {
  contentHash,
  idsOfLines,
  itemsToText,
  newId,
  positionsBetween,
  textToItems,
} from '@openkeep/shared';
import { hydrate, MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { ApiError } from './api.js';
import {
  listUnmadeIds,
  readNoteDraft,
  readUnmade,
  saveNoteDraftFields,
  saveNoteDraftItems,
  saveUnmade,
} from './drafts.js';
import {
  type ContentVars,
  type ConvertVars,
  noteMutationKeys,
  noteReady,
  notesWithQueuedItems,
  overlayPendingWrites,
  registerNoteMutationDefaults,
} from './note-mutation-defaults.js';
import { inOrder, noteWritesSettled, RESEND_AFTER_MS } from './note-queue.js';
import { PAGE } from './page.js';

/**
 * The client half of the offline merge rule (DECISIONS #63, #75) and the
 * outbox writes added for local-first: what a write made offline sends (the
 * base hash and the base text), what it leaves out, and what a merged answer
 * does to the cache and the drafts.
 */

const ID = '01920000-0000-7000-8000-0000000000aa';
const note = (over: Partial<FullNote> = {}): FullNote => ({
  id: ID,
  type: 'text',
  title: 'Server title',
  bodyHtml: '<p>server body</p>',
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

interface Sent {
  method: string;
  url: string;
  body: Record<string, unknown> | undefined;
}

describe('note outbox', () => {
  let qc: QueryClient;
  let sent: Sent[];
  let reply: (req: Sent) => Response | Promise<Response>;
  let serverUp = true;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  beforeAll(async () => {
    await initI18n('en');
    RESEND_AFTER_MS.fill(10);
  });

  beforeEach(() => {
    localStorage.clear();
    useSnackbarStore.setState({ current: null });
    sent = [];
    serverUp = true;
    reply = (req) => {
      const patch = req.body ?? {};
      return json({
        id: ID,
        title: (patch.title as string) ?? 'Server title',
        bodyHtml: (patch.bodyHtml as string) ?? '<p>server body</p>',
        hasLinks: false,
        updatedAt: '2026-12-19T01:00:00.000Z',
      });
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const req: Sent = {
          method: init.method ?? 'GET',
          url,
          body: init.body ? JSON.parse(init.body as string) : undefined,
        };
        // Whether the server is there, asked when a request got lost.
        if (req.method === 'HEAD') return new Response(null, { status: serverUp ? 200 : 502 });
        sent.push(req);
        return reply(req);
      }),
    );
    qc = new QueryClient();
    registerNoteMutationDefaults(qc);
    // Mounted like the app's client: coming back online resumes the outbox.
    qc.mount();
    qc.setQueryData(['notes'], [note()]);
  });
  afterEach(() => {
    // Forgotten before the connection is back, or what a test left waiting
    // would go out in the middle of the next one.
    qc.unmount();
    qc.clear();
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
  });

  const write = (key: readonly string[], vars: unknown) =>
    new MutationObserver<unknown, Error, unknown>(qc, { mutationKey: [...key] })
      .mutate(vars)
      .catch(() => undefined);
  const patchContent = (patch: ContentVars['patch']) =>
    write(noteMutationKeys.patchContent, { id: ID, patch });
  const reconnect = async () => {
    onlineManager.setOnline(true);
    await qc.resumePausedMutations();
    await vi.waitFor(() =>
      expect(
        qc
          .getMutationCache()
          .getAll()
          .some((m) => m.state.status === 'pending'),
      ).toBe(false),
    );
  };
  const patches = () => sent.filter((r) => r.method === 'PATCH');
  /** The titles sent, each with the one it was typed on. */
  const asked = () =>
    patches().map(({ body }) => [body?.title, (body?.baseText as { title?: string })?.title]);
  const cached = () => qc.getQueryData<FullNote[]>(['notes'])?.[0];
  const message = () => useSnackbarStore.getState().current?.message ?? '';
  const refused = () =>
    json({ type: 'about:blank', title: 'x', status: 500, code: 'internal_error' }, 500);
  const retry = () => useSnackbarStore.getState().act();

  it('an online write is plain last-writer-wins: no base', async () => {
    await patchContent({ title: 'Typed online' });
    expect(patches()).toHaveLength(1);
    expect(patches()[0]?.body).toEqual({ title: 'Typed online' });
  });

  it('an offline write names the server version it was made on', async () => {
    onlineManager.setOnline(false);
    void patchContent({ bodyHtml: '<p>offline</p>' });
    await vi.waitFor(() => expect(cached()?.bodyHtml).toBe('<p>offline</p>'));
    expect(sent).toHaveLength(0);
    await reconnect();
    expect(patches()[0]?.body).toEqual({
      bodyHtml: '<p>offline</p>',
      base: { bodyHtml: contentHash('<p>server body</p>') },
      baseText: { bodyHtml: '<p>server body</p>' },
    });
  });

  it('sends only the last offline value of a field, with the base of the first', async () => {
    onlineManager.setOnline(false);
    void patchContent({ bodyHtml: '<p>one</p>' });
    void patchContent({ bodyHtml: '<p>two</p>', title: 'T2' });
    void patchContent({ bodyHtml: '<p>three</p>' });
    await vi.waitFor(() => expect(cached()?.bodyHtml).toBe('<p>three</p>'));
    await reconnect();
    const bodies = patches().map((p) => p.body);
    expect(bodies).toEqual([
      {
        title: 'T2',
        base: { title: contentHash('Server title') },
        baseText: { title: 'Server title' },
      },
      {
        bodyHtml: '<p>three</p>',
        base: { bodyHtml: contentHash('<p>server body</p>') },
        baseText: { bodyHtml: '<p>server body</p>' },
      },
    ]);
    expect(cached()?.bodyHtml).toBe('<p>three</p>');
  });

  it('hands the check to a write made after the connection came back', async () => {
    onlineManager.setOnline(false);
    void patchContent({ bodyHtml: '<p>offline</p>' });
    await vi.waitFor(() => expect(cached()?.bodyHtml).toBe('<p>offline</p>'));
    // Back online, the user keeps typing before the queue has drained.
    onlineManager.setOnline(true);
    void patchContent({ bodyHtml: '<p>offline and more</p>' });
    await vi.waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]?.body).toEqual({
      bodyHtml: '<p>offline and more</p>',
      base: { bodyHtml: contentHash('<p>server body</p>') },
      baseText: { bodyHtml: '<p>server body</p>' },
    });
  });

  /** Titles left by tabs that were closed, in the order they were typed in. */
  const leftByTabs = (...titles: { over: string; base: string; title: string }[]) => {
    const failure = { data: undefined, error: null, failureCount: 0, failureReason: null };
    const state = { ...failure, context: undefined, status: 'pending' as const, isPaused: true };
    const mutations = titles.map(({ over, base, title }, i) => ({
      mutationKey: [...noteMutationKeys.patchContent],
      state: {
        ...{ ...state, submittedAt: i + 1 },
        variables: {
          ...{ id: ID, patch: { title }, baseText: { title: base } },
          ...{ base: { title: contentHash(base) }, on: { title: contentHash(over) } },
        },
      },
    }));
    hydrate(qc, { mutations, queries: [] });
  };

  it('stands in only for what it was written over, when two tabs wrote in the note', async () => {
    onlineManager.setOnline(false);
    const was = 'Server title';
    // The second tab was opened on what the first one had typed, and may have sent.
    leftByTabs(
      { over: was, base: was, title: 'one' },
      { over: 'one', base: 'one', title: 'one two' },
    );
    await reconnect();
    expect(asked()).toEqual([
      ['one', was],
      ['one two', 'one'],
    ]);

    // Both had the note open, and neither saw what the other typed.
    sent = [];
    onlineManager.setOnline(false);
    leftByTabs(
      { over: was, base: was, title: 'one' },
      { over: was, base: was, title: 'other' },
      { over: 'one', base: was, title: 'one, and more' },
    );
    qc.setQueryData(['notes'], [note({ title: 'one, and more' })]);
    void patchContent({ title: 'one, and more yet' });
    await vi.waitFor(() => expect(cached()?.title).toBe('one, and more yet'));
    await reconnect();
    expect(asked()).toEqual([
      ['other', was],
      ['one, and more', was],
      ['one, and more yet', 'one, and more'],
    ]);
  });

  it.each(['waits', 'is on its way'])(
    'is typed over the last words from here, not over those of a closed tab (while the last one %s)',
    async (state) => {
      const was = 'Server title';
      const answer = reply;
      let arrive = () => {};
      onlineManager.setOnline(false);
      void patchContent({ title: 'mine' });
      await vi.waitFor(() => expect(cached()?.title).toBe('mine'));
      if (state === 'is on its way') {
        reply = async (req) => {
          if (sent.length > 1) return answer(req);
          await new Promise<void>((resolve) => {
            arrive = resolve;
          });
          return answer(req);
        };
        onlineManager.setOnline(true);
        await vi.waitFor(() => expect(sent).toHaveLength(1));
      }
      // The board shows them, the editor open here still has its own.
      leftByTabs({ over: was, base: was, title: 'theirs' });
      qc.setQueryData(['notes'], [note({ title: 'theirs' })]);
      void qc.getMutationCache().resumePausedMutations();
      void patchContent({ title: 'mine, and more' });
      await vi.waitFor(() => expect(cached()?.title).toBe('mine, and more'));
      arrive();
      await reconnect();
      expect(asked()).toEqual([
        ...(state === 'waits' ? [] : [['mine', was]]),
        ['theirs', was],
        ['mine, and more', state === 'waits' ? was : 'mine'],
      ]);
    },
  );

  it.each(['arrives', 'gets lost', 'is refused'])(
    'what is typed while a write is on its way was typed on that one, unless it %s',
    async (fate) => {
      const answer = reply;
      let arrive = () => {};
      reply = async (req) => {
        if (sent.length > 1) return answer(req);
        await new Promise<void>((resolve) => {
          arrive = resolve;
        });
        if (fate === 'gets lost') throw new TypeError('Failed to fetch');
        return fate === 'is refused' ? refused() : answer(req);
      };
      onlineManager.setOnline(false);
      const first = patchContent({ title: 'one' });
      await vi.waitFor(() => expect(cached()?.title).toBe('one'));
      onlineManager.setOnline(true);
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      const second = patchContent({ title: 'one two' });
      await vi.waitFor(() => expect(cached()?.title).toBe('one two'));
      arrive();
      await Promise.all([first, second]);
      // Named the older text, the server would keep both, and "one" twice.
      const was = 'Server title';
      expect(asked()).toEqual([
        ['one', was],
        // Nobody knows whether it was the request that got lost, or the answer.
        ...(fate === 'gets lost' ? [['one', was]] : []),
        ['one two', fate === 'is refused' ? was : 'one'],
      ]);
      expect(cached()?.title).toBe('one two');
    },
  );

  it('on a merge: takes the merged text, forgets the draft, and says nothing (Keep)', async () => {
    saveNoteDraftFields(ID, { bodyHtml: '<p>mine</p>' }, { bodyHtml: '<p>server body</p>' });
    expect(readNoteDraft(ID)?.fields.bodyHtml?.baseText).toBe('<p>server body</p>');
    reply = () =>
      json({
        id: ID,
        title: 'Server title',
        bodyHtml: '<p>mine</p><p>from the phone</p>',
        hasLinks: false,
        updatedAt: '2026-12-19T01:00:00.000Z',
        merged: ['bodyHtml'],
      });
    onlineManager.setOnline(false);
    void patchContent({ bodyHtml: '<p>mine</p>' });
    await vi.waitFor(() => expect(cached()?.bodyHtml).toBe('<p>mine</p>'));
    await reconnect();
    expect(cached()?.bodyHtml).toBe('<p>mine</p><p>from the phone</p>');
    expect(readNoteDraft(ID)).toBeNull();
    expect(message()).toBe('');
  });

  it('a note created offline carries no base (nobody else can have changed it)', async () => {
    onlineManager.setOnline(false);
    const id = '01920000-0000-7000-8000-0000000000bb';
    void write(noteMutationKeys.create, {
      id,
      type: 'text',
      title: 'New',
      bodyHtml: '',
      items: [],
      pinned: false,
      color: 'default',
      background: 'none',
    });
    void write(noteMutationKeys.patchContent, { id, patch: { title: 'New edited' } });
    await vi.waitFor(() =>
      expect(qc.getQueryData<FullNote[]>(['notes'])?.some((n) => n.title === 'New edited')).toBe(
        true,
      ),
    );
    reply = (req) =>
      req.method === 'POST'
        ? json(note({ id, title: 'New' }), 201)
        : json({ id, title: 'New edited', bodyHtml: '', hasLinks: false, updatedAt: 'x' });
    await reconnect();
    expect(sent.map((r) => r.method)).toEqual(['POST', 'PATCH']);
    expect(sent[1]?.body).toEqual({ title: 'New edited' });
  });

  it('replays trash, archive and labels in order, and lays them over a refetch meanwhile', async () => {
    onlineManager.setOnline(false);
    void write(noteMutationKeys.patchState, { id: ID, patch: { archived: true } });
    void write(noteMutationKeys.setNoteLabel, { noteId: ID, labelId: 'L', on: true });
    void write(noteMutationKeys.trash, ID);
    await vi.waitFor(() => expect(cached()?.trashedAt).not.toBeNull());

    // A corpus straight from the server knows none of it yet.
    // The owner's Takeout sharees ride along untouched.
    const keepSharees = [{ email: 'ana@example.com', type: 'USER' }];
    const overlaid = overlayPendingWrites([note({ keepSharees })], qc)[0];
    expect(overlaid).toMatchObject({ archived: true, labelIds: ['L'], pinned: false, keepSharees });
    expect(overlaid?.trashedAt).not.toBeNull();

    reply = (req) =>
      req.url.endsWith('/trash')
        ? json(note({ trashedAt: '2026-12-19T02:00:00.000Z', archived: true }))
        : req.method === 'PUT'
          ? new Response(null, { status: 204 })
          : json({
              id: ID,
              pinned: false,
              archived: true,
              isTemplate: false,
              color: 'default',
              background: 'none',
              position: 'a0',
            });
    await reconnect();
    expect(sent.map((r) => `${r.method} ${r.url.replace(`/api/notes/${ID}`, '')}`)).toEqual([
      'PATCH /state',
      'PUT /labels/L',
      'POST /trash',
    ]);
  });

  /** The first request that `matches` gets lost, `times` over. */
  const lose = (matches: (req: Sent) => boolean, times = 1) => {
    const answer = reply;
    let lost = 0;
    reply = (req) => {
      if (matches(req) && lost++ < times) throw new TypeError('Failed to fetch');
      return answer(req);
    };
  };

  it('a write whose request got lost goes again from its place, before the newer ones', async () => {
    lose((req) => req.body?.title === 'Typ', 2);
    await Promise.all([patchContent({ title: 'Typ' }), patchContent({ title: 'Typed' })]);
    expect(patches().map((p) => p.body?.title)).toEqual(['Typ', 'Typ', 'Typ', 'Typed']);
    expect(cached()?.title).toBe('Typed');
    expect(message()).toBe('');
  });

  it('fails when only its own request never gets through', async () => {
    lose(() => true, 10);
    await patchContent({ title: 'Blocked' });
    expect(patches()).toHaveLength(1 + RESEND_AFTER_MS.length);
    expect(message()).toContain('could not be saved');
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('waits for a server that is out of reach, or whose proxy answers for it', async () => {
    vi.useFakeTimers();
    try {
      serverUp = false;
      const answer = reply;
      reply = () => new Response('Bad gateway', { status: 502 });
      const saved = patchContent({ title: 'Kept' });
      await vi.advanceTimersByTimeAsync(1000);
      expect(onlineManager.isOnline()).toBe(false);
      expect(message()).toBe('');
      reply = answer;
      serverUp = true;
      await vi.advanceTimersByTimeAsync(30_000);
      await saved;
      expect(onlineManager.isOnline()).toBe(true);
      expect(patches().at(-1)?.body?.title).toBe('Kept');
      expect(message()).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('"Retry" on a refused offline edit sends it again', async () => {
    onlineManager.setOnline(false);
    void patchContent({ title: 'Refused once' });
    await vi.waitFor(() => expect(cached()?.title).toBe('Refused once'));
    const answer = reply;
    reply = refused;
    await reconnect();
    expect(message()).toContain('could not be saved');
    reply = answer;
    retry();
    await vi.waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1]?.body?.title).toBe('Refused once');
  });

  it('one "Retry" sends all that was refused while it was up', async () => {
    const answer = reply;
    reply = refused;
    await patchContent({ title: 'Typed' });
    await write(noteMutationKeys.patchState, { id: ID, patch: { pinned: true } });
    sent = [];
    reply = answer;
    retry();
    await vi.waitFor(() =>
      expect(sent.map((r) => r.body)).toEqual([{ title: 'Typed' }, { pinned: true }]),
    );
  });

  it('"Retry" sends the last words that were refused, and only those', async () => {
    const answer = reply;
    reply = refused;
    saveNoteDraftFields(ID, { title: 'Hello world' });
    await patchContent({ title: 'Hello' });
    await patchContent({ title: 'Hello world', bodyHtml: '<p>a</p>' });
    await patchContent({ bodyHtml: '<p>ab</p>' });
    sent = [];
    reply = answer;
    retry();
    await vi.waitFor(() => expect(readNoteDraft(ID)).toBeNull());
    expect(sent.map((r) => r.body)).toEqual([{ title: 'Hello world' }, { bodyHtml: '<p>ab</p>' }]);
  });

  describe('a refused note', () => {
    const id = '01920000-0000-7000-8000-0000000000dd';
    const made = () => qc.getQueryData<FullNote[]>(['notes'])?.find((n) => n.id === id);
    const missing = { type: 'about:blank', title: 'x', status: 404, code: 'not_found' };
    const create = (over: Partial<FullNote> = {}) => {
      const { type, title, bodyHtml, items, pinned, color, background } = note(over);
      const fields = { type, title, bodyHtml, items, pinned, color, background };
      return write(noteMutationKeys.create, { id, ...fields });
    };
    const row = (text: string, position: string, over: Partial<NoteItem> = {}): NoteItem => ({
      ...{ id: text, text, html: '', checked: false, indent: 0 as const, position },
      ...over,
    });
    /** What the list's editor keeps on the device as it is typed in. */
    const typed = (...rows: NoteItem[]) =>
      saveNoteDraftItems(
        id,
        rows.map((r) => ({ ...r, key: r.id })),
      );
    const itemsSent = () => (sent[0]?.body?.items as NoteItem[] | undefined)?.map((i) => i.text);

    beforeEach(() => {
      onlineManager.setOnline(false);
      reply = (req) => (req.url === '/api/notes' ? refused() : json(missing, 404));
    });
    const accept = () => {
      sent = [];
      reply = (req) =>
        req.method === 'PUT'
          ? new Response(null, { status: 204 })
          : json({ ...made(), ...req.body });
    };

    it('is owed until the server has it, with what was put into it by then', async () => {
      const milk = row('milk', 'b');
      const bread = row('bread', 'c', { text: '' });
      void create({ type: 'list', bodyHtml: '', items: [milk] });
      await vi.waitFor(() => expect(listUnmadeIds()).toEqual([id]));
      // On its way from here, where another tab leaves it alone.
      expect(readUnmade(id)?.openIn).toBe(PAGE);
      typed(milk, { ...bread, text: 'bread' });
      void write(noteMutationKeys.createItem, { noteId: id, item: bread });
      void write(noteMutationKeys.patchItem, {
        noteId: id,
        itemId: 'bread',
        patch: { text: 'br' },
      });
      void write(noteMutationKeys.setNoteLabel, { noteId: id, labelId: 'L', on: true });
      await vi.waitFor(() => expect(made()?.labelIds).toEqual(['L']));
      await reconnect();
      expect(readUnmade(id)?.note.items?.map((i) => i.text)).toEqual(['milk', 'bread']);
      expect(readUnmade(id)?.labelIds).toEqual(['L']);
      expect(readUnmade(id)?.openIn).toBeUndefined();

      // Its editor is still open, and the list goes on there.
      typed(milk, row('bread', 'c'), row('eggs', 'd'));
      await write(noteMutationKeys.patchItem, { noteId: id, itemId: 'eggs', patch: { text: 'e' } });
      accept();
      retry();
      await vi.waitFor(() => expect(listUnmadeIds()).toEqual([]));
      expect(itemsSent()).toEqual(['milk', 'bread', 'eggs']);
      expect(readNoteDraft(id)).toBeNull();
    });

    it('comes back without what was deleted from its card', async () => {
      const items = [row('bread', 'b'), row('milk', 'c', { checked: true })];
      void create({ type: 'list', bodyHtml: '', items });
      typed(...items);
      void write(noteMutationKeys.deleteChecked, id);
      await vi.waitFor(() => expect(made()?.items).toHaveLength(1));
      await reconnect();
      accept();
      retry();
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(itemsSent()).toEqual(['bread']);
    });

    it('keeps what it is still to be given, made or not, through the Trash and back', async () => {
      const { type, title, bodyHtml, items, pinned, color, background } = note();
      const reminder = { remindAt: '2026-12-24T11:00:00.000Z', timezone: 'UTC' };
      const record = { labelIds: [], reminder, invites: [], openIn: 'the composer' };
      const fields = { type, title, bodyHtml, items, pinned, color, background };
      saveUnmade({ note: { id, ...fields }, ...record });
      void create();
      void write(noteMutationKeys.trash, id);
      await vi.waitFor(() => expect(readUnmade(id)?.trashed).toBe(true));
      void write(noteMutationKeys.restore, id);
      await vi.waitFor(() => expect(readUnmade(id)?.trashed).toBe(false));
      accept();
      const before = noteReady(qc, id).then(() => sent.map((r) => r.url.split('/')[4]));
      await reconnect();
      expect(await before).toEqual([undefined, 'trash', 'restore']);
      expect(readUnmade(id)).toMatchObject({ made: true, reminder });
    });

    it('is not spoken of once it was deleted for good', async () => {
      void create();
      void write(noteMutationKeys.trash, id);
      void write(noteMutationKeys.deleteForever, id);
      await vi.waitFor(() => expect(made()).toBeUndefined());
      await reconnect();
      expect(sent).toHaveLength(3);
      expect(message()).toBe('');
      expect(listUnmadeIds()).toEqual([]);
    });
  });

  it('"Retry" on a refused note makes it as it was left, with all that was put into it', async () => {
    const id = '01920000-0000-7000-8000-0000000000dd';
    const made = () => qc.getQueryData<FullNote[]>(['notes'])?.find((n) => n.id === id);
    onlineManager.setOnline(false);
    const { type, bodyHtml, items, pinned, color, background } = note({ bodyHtml: '' });
    const fields = { type, bodyHtml, items, pinned, color, background };
    void write(noteMutationKeys.create, { id, title: 'New', ...fields });
    void write(noteMutationKeys.patchContent, { id, patch: { title: 'New, and more' } });
    void write(noteMutationKeys.setNoteLabel, { noteId: id, labelId: 'L', on: true });
    void write(noteMutationKeys.patchState, { id, patch: { color: 'teal', archived: true } });
    await vi.waitFor(() => expect(made()?.archived).toBe(true));
    const missing = { type: 'about:blank', title: 'x', status: 404, code: 'not_found' };
    reply = (req) => (req.url === '/api/notes' ? refused() : json(missing, 404));
    await reconnect();
    expect(made()).toBeUndefined();

    sent = [];
    reply = (req) =>
      req.method === 'PUT' ? new Response(null, { status: 204 }) : json({ ...made(), ...req.body });
    retry();
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    // Nothing else had been said of the writes behind it: they go in the note.
    expect(sent.map((r) => `${r.method} ${r.url.replace(id, '')}`)).toEqual([
      'POST /api/notes',
      'PUT /api/notes//labels/L',
      'PATCH /api/notes//state',
    ]);
    expect(sent[0]?.body).toMatchObject({ title: 'New, and more', color: 'teal' });
    expect(made()).toMatchObject({ archived: true, labelIds: ['L'] });
  });

  it('"Empty trash" deletes what was in it, once that is there on the server', async () => {
    const [gone, later] = ['gone', 'later'].map((id) => note({ id }));
    const trashedAt = '2026-12-19T02:00:00.000Z';
    qc.setQueryData(['notes'], [gone, { ...later, trashedAt }]);
    let land = () => {};
    reply = (req) =>
      req.url.endsWith('/trash')
        ? new Promise((resolve) => {
            land = () => resolve(json({ ...gone, trashedAt }));
          })
        : json({ deleted: 1 });
    const thrown = write(noteMutationKeys.trash, 'gone');
    const emptied = write(noteMutationKeys.emptyTrash, { ids: ['gone'] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent.map((r) => r.url)).toEqual(['/api/notes/gone/trash']);
    land();
    await Promise.all([thrown, emptied]);
    expect(sent[1]).toMatchObject({ url: '/api/notes/trash/empty', body: { ids: ['gone'] } });
    expect(qc.getQueryData<FullNote[]>(['notes'])?.map((n) => n.id)).toEqual(['later']);
  });

  it('a note deleted for good leaves no draft that would make it again', async () => {
    const draft = { labelIds: [], reminder: null, invites: [] };
    for (const [key, vars] of [
      [noteMutationKeys.deleteForever, ID],
      [noteMutationKeys.emptyTrash, { ids: [ID] }],
    ] as const) {
      saveNoteDraftFields(ID, { title: 'mine' });
      saveUnmade({ note: note(), ...draft });
      onlineManager.setOnline(false);
      void write(key, vars);
      await vi.waitFor(() => expect(readUnmade(ID)).toBeNull());
      expect(readNoteDraft(ID)).toBeNull();
    }
  });

  it('"Retry" does not put old words over what was written since', async () => {
    const answer = reply;
    reply = refused;
    const pin = (pinned: boolean) =>
      write(noteMutationKeys.patchState, { id: ID, patch: { pinned } });
    await pin(true);
    await patchContent({ title: 'Old', bodyHtml: '<p>only here</p>' });
    const retry = useSnackbarStore.getState().current?.onAction;
    reply = answer;
    await patchContent({ title: 'New' });
    await pin(false);
    sent = [];
    retry?.();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toEqual({ bodyHtml: '<p>only here</p>' });
    expect(cached()?.bodyHtml).toBe('<p>only here</p>');
  });

  it('a delete that already happened (404 on replay) counts as done', async () => {
    reply = () =>
      json({ type: 'about:blank', title: 'Not found', status: 404, code: 'not_found' }, 404);
    await write(noteMutationKeys.deleteForever, ID);
    expect(qc.getQueryData<FullNote[]>(['notes'])).toEqual([]);
    const failed = qc
      .getMutationCache()
      .getAll()
      .filter((m) => m.state.status === 'error');
    expect(failed).toHaveLength(0);
    expect(message()).not.toContain('could not be saved');
  });

  it('a refused label change is reported, not swallowed', async () => {
    reply = () =>
      json({ type: 'about:blank', title: 'Not found', status: 404, code: 'not_found' }, 404);
    await write(noteMutationKeys.setNoteLabel, { noteId: ID, labelId: 'gone', on: true });
    expect(message()).toContain('could not be saved');
  });

  it('keeps media added while the create was queued when the create lands', async () => {
    const id = '01920000-0000-7000-8000-0000000000cc';
    onlineManager.setOnline(false);
    void write(noteMutationKeys.create, {
      id,
      type: 'text',
      title: 'Pic',
      bodyHtml: '',
      items: [],
      pinned: false,
      color: 'default',
      background: 'none',
    });
    await vi.waitFor(() =>
      expect(qc.getQueryData<FullNote[]>(['notes'])?.some((n) => n.id === id)).toBe(true),
    );
    const local = {
      id: 'att-local',
      kind: 'image' as const,
      mime: 'image/png',
      width: 1,
      height: 1,
      filename: null,
      hasThumb: true,
      createdAt: 'x',
      updatedAt: 'x',
      photoAttachmentId: null,
      text: null,
      textStatus: null,
    };
    qc.setQueryData<FullNote[]>(['notes'], (old) =>
      old?.map((n) => (n.id === id ? { ...n, attachments: [local] } : n)),
    );
    reply = () => json(note({ id, title: 'Pic' }), 201);
    await reconnect();
    const created = qc.getQueryData<FullNote[]>(['notes'])?.find((n) => n.id === id);
    expect(created?.attachments.map((a) => a.id)).toEqual(['att-local']);
  });

  describe('list items', () => {
    const item = (id: string, over: Partial<NoteItem> = {}): NoteItem => ({
      id,
      text: id,
      html: '',
      checked: false,
      indent: 0,
      position: `a${id}`,
      ...over,
    });
    const items = () => cached()?.items ?? [];
    const texts = () => items().map((i) => i.text);
    /** The server's own copy of the list, so an answer is what a real one would be. */
    let server: NoteItem[];

    beforeEach(() => {
      server = [item('1'), item('2')];
      qc.setQueryData(['notes'], [note({ type: 'list', items: server })]);
      reply = (req) => {
        const id = req.url.split('/items/')[1];
        if (req.method === 'POST' && req.url.endsWith('/items')) {
          const made = req.body as unknown as NoteItem;
          const there = server.find((i) => i.id === made.id);
          if (there) return json(there, 201);
          server = [...server, made];
          return json(made, 201);
        }
        if (req.method === 'DELETE') {
          server = server.filter((i) => i.id !== id);
          return new Response(null, { status: 204 });
        }
        if (req.method === 'PATCH' && id) {
          const before = server.find((i) => i.id === id);
          if (!before)
            return json({ type: 'about:blank', title: 'x', status: 404, code: 'not_found' }, 404);
          const after = { ...before, ...req.body };
          server = server.map((i) => (i.id === id ? after : i));
          return json({ item: after, cascaded: [] });
        }
        if (req.url.endsWith('/delete-checked')) server = server.filter((i) => !i.checked);
        return json({ noteId: ID, items: server });
      };
    });

    const patchItem = (itemId: string, patch: Partial<NoteItem>) =>
      write(noteMutationKeys.patchItem, { noteId: ID, itemId, patch });
    const calls = () => sent.map((r) => `${r.method} ${r.url.replace(`/api/notes/${ID}/`, '')}`);

    it('made offline, show at once, wait, and reach the server as they were left', async () => {
      onlineManager.setOnline(false);
      void patchItem('1', { text: 'one', html: '' });
      void write(noteMutationKeys.createItem, { noteId: ID, item: item('3', { text: '' }) });
      void patchItem('3', { text: 'thr', html: '' });
      void patchItem('3', { text: 'three', html: '' });
      void patchItem('3', { checked: true });
      void write(noteMutationKeys.deleteItem, { noteId: ID, itemId: '2' });
      await vi.waitFor(() => expect(texts()).toEqual(['one', 'three']));
      expect(items()[1]?.checked).toBe(true);
      expect(sent).toHaveLength(0);
      expect([...notesWithQueuedItems(qc)]).toEqual([ID]);

      await reconnect();
      expect(server.map((i) => [i.text, i.checked])).toEqual([
        ['one', false],
        ['three', true],
      ]);
      expect(texts()).toEqual(['one', 'three']);
      // The text on the way to the final one was never sent.
      expect(calls().filter((c) => c === 'PATCH items/3')).toHaveLength(2);
      expect(calls().indexOf('POST items')).toBeLessThan(calls().indexOf('PATCH items/3'));
      expect(notesWithQueuedItems(qc).size).toBe(0);
      expect(message()).toBe('');
    });

    it('lie over a corpus the server sends meanwhile', async () => {
      onlineManager.setOnline(false);
      void patchItem('1', { text: 'one', html: '' });
      void write(noteMutationKeys.deleteItem, { noteId: ID, itemId: '2' });
      await vi.waitFor(() => expect(texts()).toEqual(['one']));
      const fresh = [note({ type: 'list', items: [item('1'), item('2'), item('9')] })];
      expect(overlayPendingWrites(fresh, qc)[0]?.items.map((i) => i.text)).toEqual(['one', '9']);
    });

    it('an answer never puts back what was typed after it was asked for', async () => {
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const answer = reply;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit = {}) => {
          const req: Sent = {
            method: init.method ?? 'GET',
            url,
            body: init.body ? JSON.parse(init.body as string) : undefined,
          };
          sent.push(req);
          if (req.body?.text === 'on') await held;
          return answer(req);
        }),
      );
      const first = patchItem('1', { text: 'on', html: '' });
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      const second = patchItem('1', { text: 'one', html: '' });
      await vi.waitFor(() => expect(texts()[0]).toBe('one'));
      release();
      await first;
      expect(texts()[0]).toBe('one');
      await second;
      expect(server[0]?.text).toBe('one');
    });

    it('a list made offline has its items on the board, and they take edits', async () => {
      onlineManager.setOnline(false);
      const id = '01920000-0000-7000-8000-0000000000dd';
      void write(noteMutationKeys.create, {
        id,
        type: 'list',
        title: 'New list',
        bodyHtml: '',
        items: [
          { text: 'first', checked: false, indent: 0 },
          { text: 'second', checked: false, indent: 0 },
        ],
        pinned: false,
        color: 'default',
        background: 'none',
      });
      const made = () => qc.getQueryData<FullNote[]>(['notes'])?.find((n) => n.id === id);
      await vi.waitFor(() => expect(made()?.items.map((i) => i.text)).toEqual(['first', 'second']));
      const second = made()?.items[1]?.id ?? '';
      void write(noteMutationKeys.patchItem, {
        noteId: id,
        itemId: second,
        patch: { checked: true },
      });
      await vi.waitFor(() => expect(made()?.items[1]?.checked).toBe(true));

      const answer = reply;
      reply = (req) => {
        if (req.url !== '/api/notes' || !req.body) return answer(req);
        server = (req.body.items as NoteItem[]).map((i, n) => ({
          ...i,
          html: '',
          position: `a${n}`,
        }));
        return json(note({ id, type: 'list', title: 'New list', items: server }), 201);
      };
      await reconnect();
      // The server took the ids the device had given, so the tick found its item.
      expect(server.map((i) => [i.id === second, i.checked])).toEqual([
        [false, false],
        [true, true],
      ]);
      expect(made()?.items.map((i) => i.checked)).toEqual([false, true]);
    });

    const mirror = () => readNoteDraft(ID)?.items;
    /** What the list's editor keeps on the device as it is typed in. */
    const typed = (...rows: string[]) =>
      saveNoteDraftItems(
        ID,
        rows.map((text, i) => ({ ...item(String(i + 1), { text }), key: String(i + 1) })),
      );

    it('drop the local mirror once all of them landed, and keep it when one is refused', async () => {
      typed('one', '2');
      await patchItem('1', { text: 'one', html: '' });
      expect(mirror()).toBeUndefined();

      typed('uno', '2');
      const answer = reply;
      reply = refused;
      await patchItem('1', { text: 'uno', html: '' });
      expect(message()).toContain('could not be saved');
      expect(mirror()?.refused).toEqual(['1']);
      reply = answer;
      typed('uno', 'two');
      await patchItem('2', { text: 'two', html: '' });
      expect(mirror()?.refused).toEqual(['1']);
      // "Retry" delivers it, and then nothing is left to keep.
      retry();
      await vi.waitFor(() => expect(mirror()).toBeUndefined());
      expect(server[0]?.text).toBe('uno');
    });

    it('owe nothing any more for a refused row that a later write has brought up to date', async () => {
      const answer = reply;
      reply = refused;
      typed('uno', '2');
      await patchItem('1', { text: 'uno', html: '' });
      reply = answer;
      typed('uno, dos', '2');
      await patchItem('1', { text: 'uno, dos', html: '' });
      expect(mirror()).toBeUndefined();
    });

    it('leave the words typed since in the mirror until they are sent, too', async () => {
      typed('one, two', '2');
      await patchItem('1', { text: 'one', html: '' });
      expect(mirror()).toBeDefined();
      await patchItem('1', { text: 'one, two', html: '' });
      expect(mirror()).toBeUndefined();
    });

    it('"Retry" on refused new items sends them as they read by now, and none deleted since', async () => {
      const answer = reply;
      reply = (req) => (req.method === 'POST' ? refused() : answer(req));
      const make = (id: string) =>
        write(noteMutationKeys.createItem, { noteId: ID, item: item(id, { text: '' }) });
      typed('1', '2', 'milk', '4');
      await Promise.all([make('3'), make('4'), patchItem('3', { text: 'milk', html: '' })]);
      // To the next boot it is not one that was deleted on another device.
      expect(mirror()?.rows.map((r) => r.id)).toEqual(['1', '2', null, null]);
      typed('1', '2', 'milk');
      await write(noteMutationKeys.deleteItem, { noteId: ID, itemId: '4' });
      reply = answer;
      retry();
      await vi.waitFor(() => expect(server.map((i) => i.text)).toEqual(['1', '2', 'milk']));
      expect(texts()).toEqual(['1', '2', 'milk']);
      expect(calls().filter((call) => call === 'POST items')).toHaveLength(3);
    });

    it('a refused one goes along when the list becomes text, or the list stays as it is', async () => {
      const answer = reply;
      const toText = () => write(noteMutationKeys.convert, { id: ID, to: 'text' });
      const isListStill = () => {
        expect(cached()?.type).toBe('list');
        expect(mirror()?.refused).toEqual(['3', '2']);
      };
      reply = refused;
      typed('1', '2, too', 'milk');
      await write(noteMutationKeys.createItem, { noteId: ID, item: item('3', { text: 'milk' }) });
      await patchItem('2', { text: '2, too', html: '' });
      await toText();
      isListStill();
      // Now the rows get there, but the list does not become text.
      reply = (req) => (req.url.endsWith('/convert') ? refused() : answer(req));
      await toText();
      isListStill();
      typed('1', '2, too', 'milk, too');
      reply = (req) => {
        if (!req.url.endsWith('/convert')) return answer(req);
        const list = note({ type: 'list', items: server });
        const { bodyHtml = '' } = itemsToText(list, { bullets: false, checkedLast: true });
        return json(note({ bodyHtml }));
      };
      await toText();
      expect(cached()).toMatchObject({ type: 'text', items: [] });
      expect(cached()?.bodyHtml).toMatch(/1.*2, too.*milk, too/s);
      expect(mirror()).toBeUndefined();
    });

    it('a refused one is in the text while the list waits to become it', async () => {
      reply = refused;
      typed('1', '2', 'milk');
      await write(noteMutationKeys.createItem, { noteId: ID, item: item('3', { text: 'milk' }) });
      // The board has been fetched since, and the server knows nothing of it.
      qc.setQueryData(['notes'], [note({ type: 'list', items: server })]);
      onlineManager.setOnline(false);
      void write(noteMutationKeys.convert, { id: ID, to: 'text' });
      await vi.waitFor(() => expect(cached()?.type).toBe('text'));
      expect(cached()?.bodyHtml).toMatch(/1.*2.*milk/s);
      // The next start leaves the list alone: these are to be words of a text.
      expect(notesWithQueuedItems(qc)).toEqual(new Set([ID]));
    });

    it.each([true, false])(
      'a refused one does not come back once the completed ones are deleted (on the board: %s)',
      async (onBoard) => {
        const answer = reply;
        reply = refused;
        const milk = item('3', { text: 'milk', checked: true });
        // Ticked on the card, or in the list the server knows nothing of.
        saveNoteDraftItems(
          ID,
          [...server, { ...milk, checked: !onBoard }].map((i) => ({ ...i, key: i.id })),
        );
        await write(noteMutationKeys.createItem, { noteId: ID, item: milk });
        expect(mirror()?.refused).toEqual(['3']);
        if (!onBoard) qc.setQueryData(['notes'], [note({ type: 'list', items: server })]);
        reply = answer;
        await write(noteMutationKeys.deleteChecked, ID);
        expect(texts()).toEqual(['1', '2']);
        expect(mirror()).toBeUndefined();
      },
    );

    it('a refused one that was unticked on the card stays', async () => {
      const answer = reply;
      reply = refused;
      const milk = item('3', { text: 'milk' });
      // Ticked where it was typed, in the open list, before that.
      saveNoteDraftItems(
        ID,
        [...server, { ...milk, checked: true }].map((i) => ({ ...i, key: i.id })),
      );
      await write(noteMutationKeys.createItem, { noteId: ID, item: milk });
      reply = answer;
      await write(noteMutationKeys.deleteChecked, ID);
      expect(mirror()?.rows.map((row) => row.text)).toContain('milk');
    });

    it('what is typed into a new item waits for it, even when its request got lost', async () => {
      lose((req) => req.method === 'POST');
      const made = write(noteMutationKeys.createItem, {
        noteId: ID,
        item: item('3', { text: '' }),
      });
      const typed = patchItem('3', { text: 'milk', html: '' });
      await Promise.all([made, typed]);
      expect(calls()).toEqual(['POST items', 'POST items', 'PATCH items/3']);
      expect(server.map((i) => i.text)).toEqual(['1', '2', 'milk']);
      expect(texts()).toEqual(['1', '2', 'milk']);
    });

    it('waits for an item that another tab has yet to make', async () => {
      const milk = { ...server[0]!, id: '9', text: 'milk' };
      qc.setQueryData(['notes'], [note({ type: 'list', items: [milk] })]);
      const answer = reply;
      reply = async (req) => {
        const answered = await answer(req);
        if (!server.some((i) => i.id === '9')) server = [...server, milk];
        return answered;
      };
      await patchItem('9', { text: 'milk, two litres', html: '' });
      expect(patches()).toHaveLength(2);
      expect(server.find((i) => i.id === '9')?.text).toBe('milk, two litres');
      expect(cached()?.items.map((i) => i.text)).toEqual(['milk, two litres']);
    });

    it('an item deleted on another device meanwhile is not a failure', async () => {
      onlineManager.setOnline(false);
      void patchItem('2', { text: 'two', html: '' });
      void write(noteMutationKeys.deleteItem, { noteId: ID, itemId: '1' });
      await vi.waitFor(() => expect(texts()).toEqual(['two']));
      server = [];
      reply = () => json({ type: 'about:blank', title: 'x', status: 404, code: 'not_found' }, 404);
      await reconnect();
      expect(message()).toBe('');
    });
  });

  describe('showing and hiding the checkboxes', () => {
    /** The note as the server has it: it does to it what the real one would. */
    let server: FullNote;
    const texts = (n: FullNote | undefined) => n?.items.map((i) => i.text);
    const LINE_TOO_LONG =
      "We can't show checkboxes due to a character limit. Try shortening the lengths of your lines.";
    const convert = (vars: Omit<ConvertVars, 'id'>) =>
      write(noteMutationKeys.convert, { id: ID, ...vars });
    const calls = () =>
      sent.map((r) => `${r.method} ${r.url.replace(`/api/notes/${ID}`, '')}`.trim());

    beforeEach(() => {
      server = note({ bodyHtml: '<p>milk</p>' });
      qc.setQueryData(['notes'], [server]);
      reply = (req) => {
        const itemId = req.url.split('/items/')[1];
        if (req.url.endsWith('/convert')) {
          const { to, lines, back } = req.body as unknown as ConvertVars;
          if (to === server.type) return json(server);
          if (to === 'list') {
            const made = back?.items ?? textToItems(server.bodyHtml).items ?? [];
            const positions = positionsBetween(null, null, made.length);
            const ids = idsOfLines(
              made.map((x) => x.text),
              lines ?? [],
            );
            const items = made.map((x, i) => ({
              ...x,
              html: x.html ?? '',
              id: ('id' in x && x.id) || ids[i] || newId(),
              position: positions[i]!,
            }));
            server = { ...server, type: 'list', bodyHtml: back?.bodyHtml ?? '', items };
          } else {
            const { bodyHtml } = back ?? itemsToText(server, { bullets: false, checkedLast: true });
            server = { ...server, type: 'text', bodyHtml: bodyHtml ?? '', items: [] };
          }
          return json(server);
        }
        if (itemId) {
          if (!server.items.some((i) => i.id === itemId))
            return json({ type: 'about:blank', title: 'x', status: 404, code: 'not_found' }, 404);
          const items = server.items.map((i) => (i.id === itemId ? { ...i, ...req.body } : i));
          server = { ...server, items };
          return json({ item: items.find((i) => i.id === itemId), cascaded: [] });
        }
        const { title = server.title, bodyHtml = server.bodyHtml } = req.body as Partial<FullNote>;
        server = { ...server, title, bodyHtml };
        return json(server);
      };
    });

    it('takes the words typed just before along, and is on the board at once', async () => {
      const typed = patchContent({ bodyHtml: '<p>milk</p><p>bread</p>' });
      const shown = convert({ to: 'list' });
      await vi.waitFor(() => expect(texts(cached())).toEqual(['milk', 'bread']));
      expect(texts(server)).toEqual([]);
      const ids = cached()?.items.map((i) => i.id);
      await Promise.all([typed, shown]);
      expect(calls()).toEqual(['PATCH', 'POST /convert']);
      expect(server.items.map((i) => i.id)).toEqual(ids);
      expect(cached()).toMatchObject({ type: 'list', bodyHtml: '', items: server.items });
    });

    it('lets the new items be typed into before the server has them', async () => {
      const shown = convert({ to: 'list' });
      await vi.waitFor(() => expect(cached()?.type).toBe('list'));
      const itemId = cached()!.items[0]!.id;
      const typed = write(noteMutationKeys.patchItem, {
        noteId: ID,
        itemId,
        patch: { text: 'milk, two', html: '' },
      });
      await Promise.all([shown, typed]);
      expect(texts(server)).toEqual(['milk, two']);
      expect(texts(cached())).toEqual(['milk, two']);
    });

    it('finds the items typed into when the text has changed on another device', async () => {
      const shown = convert({ to: 'list' });
      await vi.waitFor(() => expect(cached()?.type).toBe('list'));
      const itemId = cached()!.items[0]!.id;
      // The server has a line more by the time it hears of the list.
      server = { ...server, bodyHtml: '<p>eggs</p><p>milk</p>' };
      const patch = { text: 'milk, two', html: '' };
      await Promise.all([shown, write(noteMutationKeys.patchItem, { noteId: ID, itemId, patch })]);
      expect(texts(server)).toEqual(['eggs', 'milk, two']);
      expect(texts(cached())).toEqual(['eggs', 'milk, two']);
    });

    it('offline, keeps both what was typed before it and after it', async () => {
      onlineManager.setOnline(false);
      void patchContent({ bodyHtml: '<p>milk</p><p>bread</p>' });
      void convert({ to: 'list' });
      void patchContent({ bodyHtml: '<p>For the week</p>' });
      await vi.waitFor(() => expect(cached()?.bodyHtml).toBe('<p>For the week</p>'));
      // A copy fresh from the server shows the same, under the same names.
      const ids = cached()?.items.map((i) => i.id);
      const fresh = overlayPendingWrites([note({ bodyHtml: '<p>milk</p>' })], qc)[0];
      expect(texts(fresh)).toEqual(['milk', 'bread']);
      expect(fresh?.items.map((i) => i.id)).toEqual(ids);

      await reconnect();
      expect(server).toMatchObject({ type: 'list', bodyHtml: '<p>For the week</p>' });
      expect(server.items.map((i) => [i.id, i.text])).toEqual([
        [ids?.[0], 'milk'],
        [ids?.[1], 'bread'],
      ]);
      // The text of the list is this device's own: there is nothing to compare it with.
      expect(sent.at(-1)?.body).toEqual({ bodyHtml: '<p>For the week</p>' });
    });

    it('writes the list out as this account has it, and Undo gives it back whole', async () => {
      const item = (text: string, over: Partial<NoteItem> = {}): NoteItem => ({
        id: newId(),
        text,
        html: '',
        checked: false,
        indent: 0,
        position: 'a0',
        ...over,
      });
      const items = [
        item('eggs', { checked: true }),
        item('milk', { position: 'a1' }),
        item('skimmed', { indent: 1, position: 'a2' }),
      ];
      server = note({ type: 'list', bodyHtml: '', items });
      qc.setQueryData(['notes'], [server]);
      qc.setQueryData(['settings'], { openkeepExtras: false, moveCheckedToBottom: false });
      const hidden = convert({ to: 'text' });
      await vi.waitFor(() =>
        expect(cached()?.bodyHtml).toBe('<p>eggs</p><p>milk</p><p>skimmed</p>'),
      );
      await hidden;
      await convert({ to: 'list', back: { bodyHtml: '', items } });
      const read = (n: FullNote | undefined) => n?.items.map((i) => [i.id, i.checked, i.indent]);
      expect(read(server)).toEqual(items.map((i) => [i.id, i.checked, i.indent]));
      expect(read(cached())).toEqual(read(server));
    });

    it('does nothing, and says why, when the note does not fit', async () => {
      const long = `<p>${'x'.repeat(1001)}</p>`;
      qc.setQueryData(['notes'], [note({ bodyHtml: long })]);
      await convert({ to: 'list' });
      expect(sent).toEqual([]);
      expect(cached()).toMatchObject({ type: 'text', bodyHtml: long });
      expect(message()).toBe(LINE_TOO_LONG);
    });

    it('goes back to the text when only the server knows that it does not fit', async () => {
      reply = () =>
        json({ type: 'about:blank', title: 'x', status: 409, code: 'convert_line_too_long' }, 409);
      await convert({ to: 'list' });
      expect(cached()).toMatchObject({ type: 'text', bodyHtml: '<p>milk</p>', items: [] });
      expect(message()).toBe(LINE_TOO_LONG);
    });
  });
});

describe('inOrder', () => {
  /** Runs `lanes` on one note and tells which had started before any had finished. */
  const startedTogether = async (lanes: Parameters<typeof inOrder>[2][]) => {
    const started: number[] = [];
    let finish: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const all = lanes.map((lane, i) =>
      inOrder(
        ID,
        () => {
          started.push(i);
          return gate;
        },
        lane,
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    const first = [...started];
    finish();
    await Promise.all(all);
    expect(started).toHaveLength(lanes.length);
    return first;
  };

  it('writes to different items go together; to the same one, in order', async () => {
    expect(await startedTogether([{ item: 'a' }, { item: 'b' }, { item: 'a' }])).toEqual([0, 1]);
  });

  it('a write to the whole list waits for its items and holds back the later ones', async () => {
    expect(await startedTogether([{ item: 'a' }, 'items', { item: 'b' }])).toEqual([0]);
  });

  it('an upload holds back neither the text nor the list, only a write to the note', async () => {
    expect(await startedTogether(['media', { item: 'a' }, 'items', 'media'])).toEqual([0, 1]);
    expect(await startedTogether(['media', 'note'])).toEqual([0]);
  });

  it('nothing goes before the note itself, and a failure stops nothing', async () => {
    expect(await startedTogether(['note', { item: 'a' }, 'media', 'items'])).toEqual([0]);
    const refusal = new ApiError({
      type: 'about:blank',
      title: 'no',
      status: 409,
      code: 'conflict',
    });
    const failed = inOrder(ID, () => Promise.reject(refusal));
    const next = inOrder(ID, async () => 'sent', { item: 'a' });
    await expect(failed).rejects.toBe(refusal);
    await expect(next).resolves.toBe('sent');
  });

  it('noteWritesSettled waits for every lane', async () => {
    let done = 0;
    for (const lane of ['media', 'items', { item: 'a' }] as const) {
      void inOrder(
        ID,
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          done += 1;
        },
        lane,
      );
    }
    await noteWritesSettled(ID);
    expect(done).toBe(3);
  });
});
