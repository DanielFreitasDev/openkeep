// @vitest-environment happy-dom
import type { DrawingData, FullNote } from '@openkeep/shared';
import { MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useUploadsStore } from '../stores/uploads.js';
import { attachmentFileUrl, attachmentThumbUrl } from './attachments-api.js';
import { dropUnmade, saveUnmade } from './drafts.js';
import { memoryAccountDb } from './local-db.js';
import {
  discardMedia,
  drain,
  enqueueDrawing,
  enqueueMedia,
  hasMemoryOnlyMedia,
  hasUnsyncedMedia,
  type MediaRecord,
  mediaRecord,
  retryUploads,
  startMediaOutbox,
  stopMediaOutbox,
} from './media-outbox.js';
import { noteMutationKeys, registerNoteMutationDefaults } from './note-mutation-defaults.js';
import { applyNotesOverlays } from './notes-overlay.js';
import { holdRemoval } from './removals.js';

const NOTE = '01920000-0000-7000-8000-0000000000dd';
const baseNote: FullNote = {
  id: NOTE,
  type: 'text',
  title: 'Pics',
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
};

const png = () => new File([new Uint8Array([137, 80, 78, 71])], 'dot.png', { type: 'image/png' });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const serverAttachment = (id: string) => ({
  id,
  kind: 'image',
  mime: 'image/png',
  width: 1,
  height: 1,
  filename: null,
  hasThumb: true,
  createdAt: '2026-12-19T00:00:00.000Z',
  updatedAt: '2026-12-19T00:00:00.000Z',
  photoAttachmentId: null,
});

describe('offline media queue', () => {
  let qc: QueryClient;
  let calls: string[];
  let reply: (url: string) => Promise<Response> | Response;

  beforeAll(async () => {
    await initI18n('en');
  });

  beforeEach(() => {
    // Nothing here is about the size of a picture, and no page loads one.
    vi.stubGlobal(
      'Image',
      class {
        onerror = () => {};
        set src(_: string) {
          queueMicrotask(() => this.onerror());
        }
      },
    );
    calls = [];
    reply = (url) => json(serverAttachment(new URL(url, 'http://x').searchParams.get('id')!), 201);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        return reply(url);
      }),
    );
    useSnackbarStore.setState({ current: null });
    qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerNoteMutationDefaults(qc);
    qc.setQueryData(['notes'], [baseNote]);
  });
  afterEach(() => {
    stopMediaOutbox();
    onlineManager.setOnline(true);
    qc.clear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const attachments = () => qc.getQueryData<FullNote[]>(['notes'])?.[0]?.attachments ?? [];
  const message = () => useSnackbarStore.getState().current?.message ?? '';

  it('offline: stored with its metadata, shown from the local blob, nothing sent', async () => {
    const db = memoryAccountDb('u');
    await startMediaOutbox(qc, db);
    onlineManager.setOnline(false);
    const id = await enqueueMedia(qc, { noteId: NOTE, kind: 'image', file: png() });

    expect(calls).toEqual([]);
    expect(attachments().map((a) => a.id)).toEqual([id]);
    expect(attachmentThumbUrl(id)).toMatch(/^blob:/);
    expect(attachmentFileUrl(id)).toBe(attachmentThumbUrl(id));
    const stored = await db.media.get<MediaRecord>(id);
    expect(stored).toMatchObject({
      noteId: NOTE,
      kind: 'image',
      name: 'dot.png',
      type: 'image/png',
    });
    expect(stored?.blob).toBeInstanceOf(Blob);
    expect(hasUnsyncedMedia()).toBe(true);
  });

  it('uploads once on reconnect, with its id, and switches to the server copy', async () => {
    const db = memoryAccountDb('u');
    await startMediaOutbox(qc, db);
    onlineManager.setOnline(false);
    const id = await enqueueMedia(qc, { noteId: NOTE, kind: 'image', file: png() });
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));

    expect(calls).toEqual([`/api/notes/${NOTE}/attachments?id=${id}`]);
    expect(attachments()).toEqual([serverAttachment(id)]);
    expect(attachmentThumbUrl(id)).toBe(`/api/attachments/${id}/thumb`);
    expect(await db.media.values()).toEqual([]);
  });

  it('survives a restart: a new page finds it on disk and uploads it', async () => {
    const db = memoryAccountDb('u');
    await startMediaOutbox(qc, db);
    onlineManager.setOnline(false);
    const id = await enqueueMedia(qc, { noteId: NOTE, kind: 'audio', file: png() });
    stopMediaOutbox();

    // The next page: a corpus fresh from the server knows nothing of it.
    const next = new QueryClient();
    next.setQueryData(['notes'], [baseNote]);
    onlineManager.setOnline(false);
    await startMediaOutbox(next, db);
    expect(next.getQueryData<FullNote[]>(['notes'])?.[0]?.attachments.map((a) => a.id)).toEqual([
      id,
    ]);
    expect(applyNotesOverlays([baseNote], next)[0]?.attachments.map((a) => a.id)).toEqual([id]);
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(calls).toEqual([`/api/notes/${NOTE}/audio?id=${id}`]));
  });

  it('an interrupted upload is retried with the same id (the server dedupes it)', async () => {
    const db = memoryAccountDb('u');
    let attempts = 0;
    reply = (url) => {
      attempts++;
      if (attempts === 1) throw new TypeError('Failed to fetch');
      return json(serverAttachment(new URL(url, 'http://x').searchParams.get('id')!), 200);
    };
    await startMediaOutbox(qc, db);
    const id = await enqueueMedia(qc, { noteId: NOTE, kind: 'file', file: png() });
    await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false), { timeout: 5000 });
    expect(calls).toHaveLength(2);
    expect(new Set(calls)).toEqual(new Set([`/api/notes/${NOTE}/files?id=${id}`]));
    expect(attachments().filter((a) => a.id === id)).toHaveLength(1);
  });

  it('waits for the note it belongs to while that note is still being created', async () => {
    const db = memoryAccountDb('u');
    await startMediaOutbox(qc, db);
    const fresh = '01920000-0000-7000-8000-0000000000ee';
    onlineManager.setOnline(false);
    void new MutationObserver<unknown, Error, unknown>(qc, {
      mutationKey: [...noteMutationKeys.create],
    })
      .mutate({
        id: fresh,
        type: 'text',
        title: 'New',
        bodyHtml: '',
        items: [],
        pinned: false,
        color: 'default',
        background: 'none',
      })
      .catch(() => undefined);
    await enqueueMedia(qc, { noteId: fresh, kind: 'image', file: png() });
    reply = (url) =>
      url === '/api/notes'
        ? json({ ...baseNote, id: fresh, title: 'New' }, 201)
        : json(serverAttachment(new URL(url, 'http://x').searchParams.get('id')!), 201);
    qc.mount();
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
    expect(calls[0]).toBe('/api/notes');
    expect(calls[1]).toMatch(new RegExp(`^/api/notes/${fresh}/attachments\\?id=`));
    qc.unmount();
  });

  it('waits for a note whose making was refused, and is on it again with its "Retry"', async () => {
    const db = memoryAccountDb('u');
    await startMediaOutbox(qc, db);
    const id = '01920000-0000-7000-8000-0000000000ef';
    const { type, title, bodyHtml, items, pinned, color, background } = baseNote;
    const input = { id, type, title, bodyHtml, items, pinned, color, background };
    const refused = { type: 'about:blank', title: 'x', status: 500, code: 'internal_error' };
    reply = () => json(refused, 500);
    const made = new MutationObserver<unknown, Error, unknown>(qc, {
      mutationKey: [...noteMutationKeys.create],
    })
      .mutate(input)
      .catch(() => undefined);
    const picture = await enqueueMedia(qc, { noteId: id, kind: 'image', file: png() });
    await made;
    await drain();
    expect(calls).toEqual(['/api/notes']);

    reply = (url) =>
      url === '/api/notes'
        ? json({ ...baseNote, id }, 201)
        : json(serverAttachment(new URL(url, 'http://x').searchParams.get('id')!), 201);
    useSnackbarStore.getState().act();
    const again = qc.getQueryData<FullNote[]>(['notes'])?.find((n) => n.id === id);
    expect(again?.attachments.map((a) => a.id)).toEqual([picture]);
    await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
    expect(calls).toHaveLength(3);
  });

  it('waits, after a reload too, for a note that is still to be made', async () => {
    const id = '01920000-0000-7000-8000-0000000000ef';
    saveUnmade({ note: { ...baseNote, id }, labelIds: [], reminder: null, invites: [] });
    const db = memoryAccountDb('u');
    await startMediaOutbox(qc, db);
    await enqueueMedia(qc, { noteId: id, kind: 'image', file: png() });
    await drain();
    expect(calls).toEqual([]);
    dropUnmade(id);
    await drain();
    await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
  });

  it('a full browser keeps it in memory, says so, and still uploads it', async () => {
    const db = memoryAccountDb('u');
    vi.spyOn(db.media, 'set').mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
    await startMediaOutbox(qc, db);
    onlineManager.setOnline(false);
    const id = await enqueueMedia(qc, { noteId: NOTE, kind: 'image', file: png() });
    expect(message()).toContain('out of storage');
    expect(hasMemoryOnlyMedia()).toBe(true);
    expect(attachments().map((a) => a.id)).toEqual([id]);
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(hasMemoryOnlyMedia()).toBe(false));
    expect(calls).toHaveLength(1);
  });

  it('a full account keeps the item on the note, says so, and retries at the next start', async () => {
    const db = memoryAccountDb('u');
    reply = () =>
      json(
        { type: 'about:blank', title: 'Full', status: 413, code: 'storage_quota_exceeded' },
        413,
      );
    await startMediaOutbox(qc, db);
    const id = await enqueueMedia(qc, { noteId: NOTE, kind: 'image', file: png() });
    await vi.waitFor(() => expect(message()).toContain('storage is full'));
    expect(attachments().map((a) => a.id)).toEqual([id]);
    expect((await db.media.get<MediaRecord>(id))?.status).toBe('failed');

    expect(useUploadsStore.getState().byId).toEqual({ [id]: 'failed' });

    // Nothing is retried in a loop…
    await drain();
    expect(calls).toHaveLength(1);
    // …but the next start tries again, and space has been freed by then.
    reply = (url) => json(serverAttachment(new URL(url, 'http://x').searchParams.get('id')!), 201);
    await startMediaOutbox(qc, db);
    await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
    expect(calls).toHaveLength(2);
  });

  it('“Retry” sends what did not fit again, at once', async () => {
    const db = memoryAccountDb('u');
    reply = () =>
      json(
        { type: 'about:blank', title: 'Full', status: 413, code: 'storage_quota_exceeded' },
        413,
      );
    await startMediaOutbox(qc, db);
    const id = await enqueueMedia(qc, { noteId: NOTE, kind: 'image', file: png() });
    await vi.waitFor(() => expect(useUploadsStore.getState().byId[id]).toBe('failed'));

    reply = (url) => json(serverAttachment(new URL(url, 'http://x').searchParams.get('id')!), 201);
    retryUploads('another note');
    expect(useUploadsStore.getState().byId[id]).toBe('failed');
    retryUploads(NOTE);
    expect(useUploadsStore.getState().byId[id]).toBe('sending');
    await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
    expect(useUploadsStore.getState().byId).toEqual({});
    expect(calls).toHaveLength(2);
  });

  it('a refused file leaves the note with the reason, in the language of the page', async () => {
    const db = memoryAccountDb('u');
    reply = () =>
      json(
        {
          type: 'about:blank',
          title: 'Unsupported',
          status: 415,
          code: 'unsupported_media_type',
          detail: 'Unsupported file type',
        },
        415,
      );
    await startMediaOutbox(qc, db);
    await enqueueMedia(qc, { noteId: NOTE, kind: 'file', file: png() });
    await vi.waitFor(() => expect(message()).toMatch(/^Can’t upload this file\. We accept PDF, /));
    await enqueueMedia(qc, { noteId: NOTE, kind: 'image', file: png() });
    await vi.waitFor(() => expect(message()).toMatch(/^Can’t upload this file\. We accept GIF, /));
    expect(attachments()).toEqual([]);
    expect(await db.media.values()).toEqual([]);
    expect(useUploadsStore.getState().byId).toEqual({});
  });

  it('a transient server error keeps the item and retries', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const db = memoryAccountDb('u');
    let attempts = 0;
    reply = (url) =>
      ++attempts === 1
        ? json(
            { type: 'about:blank', title: 'Bad gateway', status: 502, code: 'internal_error' },
            502,
          )
        : json(serverAttachment(new URL(url, 'http://x').searchParams.get('id')!), 201);
    await startMediaOutbox(qc, db);
    await enqueueMedia(qc, { noteId: NOTE, kind: 'image', file: png() });
    await vi.waitFor(() => expect(attempts).toBe(1));
    expect(hasUnsyncedMedia()).toBe(true);
    // One hiccup is not worth a word.
    expect(Object.values(useUploadsStore.getState().byId)).toEqual(['sending']);
    await vi.advanceTimersByTimeAsync(1500);
    await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
  });

  it('says that an upload failed after three tries, and goes on trying', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const db = memoryAccountDb('u');
    let attempts = 0;
    reply = (url) =>
      ++attempts <= 3
        ? json({ type: 'about:blank', title: 'Bad', status: 502, code: 'internal_error' }, 502)
        : json(serverAttachment(new URL(url, 'http://x').searchParams.get('id')!), 201);
    await startMediaOutbox(qc, db);
    const id = await enqueueMedia(qc, { noteId: NOTE, kind: 'image', file: png() });
    await vi.advanceTimersByTimeAsync(3500);
    await vi.waitFor(() => expect(attempts).toBe(3));
    await vi.waitFor(() => expect(useUploadsStore.getState().byId).toEqual({ [id]: 'failed' }));
    await vi.advanceTimersByTimeAsync(4500);
    await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
    expect(useUploadsStore.getState().byId).toEqual({});
  });

  it('removing an item that never uploaded is local only', async () => {
    const db = memoryAccountDb('u');
    await startMediaOutbox(qc, db);
    onlineManager.setOnline(false);
    const id = await enqueueMedia(qc, { noteId: NOTE, kind: 'image', file: png() });
    await discardMedia(qc, NOTE, id);
    expect(attachments()).toEqual([]);
    expect(await db.media.values()).toEqual([]);
    onlineManager.setOnline(true);
    await drain();
    expect(calls).toEqual([]);
  });

  /** A drawing goes the same way, but can be drawn on again before it is sent (MATRIX DRAW-08). */
  describe('drawings', () => {
    const D = '01920000-0000-7000-8000-00000000d0d0';
    const ink = (strokes: number): DrawingData => ({
      version: 1,
      width: 100,
      height: 100,
      background: 'none',
      strokes: Array.from({ length: strokes }, () => ({
        tool: 'pen',
        color: '#000000',
        size: 2,
        points: [1, 1],
      })),
      photoAttachmentId: null,
    });
    const save = (strokes: number, { id = D, after }: { id?: string; after?: string } = {}) =>
      enqueueDrawing(qc, {
        noteId: NOTE,
        id,
        file: new File(['png'], 'drawing.png', { type: 'image/png' }),
        size: { width: 100, height: 100 },
        drawing: ink(strokes),
        after,
      });
    const stored = (id = D) => ({ ...serverAttachment(id), kind: 'drawing' });
    const refusal = (status: number, code: string) =>
      json({ type: 'about:blank', title: 'No', status, code }, status);
    /** What went out: the method, the address and how many strokes it carried. */
    const sent = () =>
      vi.mocked(fetch).mock.calls.map(([url, init]) => {
        const form = init?.body instanceof FormData ? init.body.get('drawing') : null;
        const strokes = form ? (JSON.parse(String(form)) as DrawingData).strokes.length : null;
        return [init?.method, String(url), strokes].filter((v) => v !== null).join(' ');
      });
    const POST = `POST /api/notes/${NOTE}/drawings?id=${D}`;
    const PUT = `PUT /api/attachments/${D}/drawing`;
    const withNote = (...attachments: unknown[]) =>
      qc.setQueryData(['notes'], [{ ...baseNote, attachments }]);
    beforeEach(() => {
      reply = () => json(stored(), 201);
    });

    /** Answers the first request only when told to. */
    const holdFirst = () => {
      let answer = () => {};
      const answered = new Promise<void>((resolve) => (answer = resolve));
      let asked = 0;
      reply = async () => {
        if (++asked === 1) await answered;
        return json(stored(), 201);
      };
      return answer;
    };

    it('saved again while it waits, it goes once, with its last ink', async () => {
      const db = memoryAccountDb('u');
      await startMediaOutbox(qc, db);
      onlineManager.setOnline(false);
      await save(1);
      await save(2);
      expect(attachments()).toMatchObject([{ id: D, kind: 'drawing' }]);
      expect(await db.media.values<MediaRecord>()).toMatchObject([{ drawing: ink(2) }]);
      expect(mediaRecord(D)?.drawing).toEqual(ink(2));
      onlineManager.setOnline(true);
      await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
      expect(sent()).toEqual([`${POST} 2`]);
      expect(attachments()).toEqual([stored()]);
    });

    it('drawn on while it is on its way, it goes again as new ink for the same drawing', async () => {
      await startMediaOutbox(qc, memoryAccountDb('u'));
      const answer = holdFirst();
      await save(1);
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      await save(2);
      answer();
      await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
      expect(sent()).toEqual([`${POST} 1`, `${PUT} 2`]);
    });

    it('taken off the note while it is on its way, it is deleted on the server too', async () => {
      await startMediaOutbox(qc, memoryAccountDb('u'));
      const answer = holdFirst();
      await save(1);
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      await discardMedia(qc, NOTE, D);
      answer();
      await vi.waitFor(() => expect(calls).toHaveLength(2));
      expect(sent()).toEqual([`${POST} 1`, `DELETE /api/attachments/${D}`]);
      expect(attachments()).toEqual([]);
    });

    it('is not sent while its removal can still be undone', async () => {
      await startMediaOutbox(qc, memoryAccountDb('u'));
      onlineManager.setOnline(false);
      await save(1);
      const hold = holdRemoval([D]);
      onlineManager.setOnline(true);
      await drain();
      expect(calls).toEqual([]);
      hold.release();
      await drain();
      expect(sent()).toEqual([`${POST} 1`]);
    });

    it('new ink for a drawing the server has replaces it there', async () => {
      withNote(stored());
      await startMediaOutbox(qc, memoryAccountDb('u'));
      await save(3);
      await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
      expect(sent()).toEqual([`${PUT} 3`]);
    });

    it('drawn on here while it was deleted elsewhere, it comes back', async () => {
      withNote(stored());
      reply = (url) => (url.endsWith('/drawing') ? refusal(404, 'not_found') : json(stored(), 201));
      await startMediaOutbox(qc, memoryAccountDb('u'));
      await save(3);
      await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
      expect(sent()).toEqual([`${PUT} 3`, `${POST} 3`]);
      expect(attachments()).toEqual([stored()]);
    });

    it('refused, it stays on the note: nowhere else is there a copy', async () => {
      const db = memoryAccountDb('u');
      reply = () => refusal(400, 'attachment_limit_reached');
      await startMediaOutbox(qc, db);
      await save(1);
      await vi.waitFor(() => expect(message()).toBe('A note can have up to 25 attachments.'));
      expect(attachments()).toMatchObject([{ id: D }]);
      await vi.waitFor(async () =>
        expect(await db.media.values<MediaRecord>()).toMatchObject([{ status: 'failed' }]),
      );
    });

    it('refused to whoever may not write on the note, it leaves it', async () => {
      reply = () => refusal(403, 'forbidden');
      await startMediaOutbox(qc, memoryAccountDb('u'));
      await save(1);
      await vi.waitFor(() => expect(attachments()).toEqual([]));
      expect(hasUnsyncedMedia()).toBe(false);
    });

    it('a new page stands right after the drawing it was opened from', async () => {
      const [first, second] = [`${D.slice(0, -1)}1`, `${D.slice(0, -1)}2`];
      withNote(stored(first), stored(second));
      await startMediaOutbox(qc, memoryAccountDb('u'));
      onlineManager.setOnline(false);
      await save(1, { after: first });
      expect(attachments().map((a) => a.id)).toEqual([first, D, second]);
      onlineManager.setOnline(true);
      await vi.waitFor(() => expect(hasUnsyncedMedia()).toBe(false));
      expect(sent()).toEqual([`${POST}&after=${first} 1`]);
      expect(attachments().map((a) => a.id)).toEqual([first, D, second]);
    });
  });
});
