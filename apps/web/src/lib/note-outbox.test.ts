// @vitest-environment happy-dom
import type { FullNote } from '@openkeep/shared';
import { contentHash } from '@openkeep/shared';
import { MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { readNoteDraft, saveNoteDraftFields } from './drafts.js';
import {
  type ContentVars,
  noteMutationKeys,
  overlayPendingWrites,
  registerNoteMutationDefaults,
} from './note-mutation-defaults.js';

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
  let reply: (req: Sent) => Response;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  beforeAll(async () => {
    await initI18n('en');
  });

  beforeEach(() => {
    localStorage.clear();
    useSnackbarStore.setState({ current: null });
    sent = [];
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
        sent.push(req);
        return reply(req);
      }),
    );
    qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerNoteMutationDefaults(qc);
    // Mounted like the app's client: coming back online resumes the outbox.
    qc.mount();
    qc.setQueryData(['notes'], [note()]);
  });
  afterEach(() => {
    onlineManager.setOnline(true);
    qc.unmount();
    qc.clear();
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
  const cached = () => qc.getQueryData<FullNote[]>(['notes'])?.[0];
  const message = () => useSnackbarStore.getState().current?.message ?? '';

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
});
