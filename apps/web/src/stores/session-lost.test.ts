// @vitest-environment happy-dom
import type { FullNote } from '@openkeep/shared';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { api } from '../lib/api.js';
import { memoryAccountDb } from '../lib/local-db.js';
import { enqueueMedia, startMediaOutbox, stopMediaOutbox } from '../lib/media-outbox.js';
import { noteMutationKeys, registerNoteMutationDefaults } from '../lib/note-mutation-defaults.js';
import { sessionEnding, sessionFound, useSessionLost } from './session-lost.js';
import { useSnackbarStore } from './snackbar.js';

const note: FullNote = {
  id: '01920000-0000-7000-8000-00000000e401',
  type: 'text',
  title: 'Before',
  bodyHtml: '',
  hasLinks: false,
  hiddenLinks: [],
  linkPreviews: [],
  completedCollapsed: false,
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
  createdAt: '2026-12-22T00:00:00.000Z',
  updatedAt: '2026-12-22T00:00:00.000Z',
};

/** A session that ends, or is ended elsewhere, while the page is still open. */
describe('a lost session', () => {
  let qc: QueryClient;
  let asked: string[];

  beforeAll(async () => {
    await initI18n('en');
  });
  beforeEach(() => {
    asked = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        asked.push(url);
        return new Response(
          JSON.stringify({
            type: 'about:blank',
            title: 'Unauthorized',
            status: 401,
            code: 'unauthorized',
          }),
          { status: 401, headers: { 'content-type': 'application/json' } },
        );
      }),
    );
    sessionFound();
    useSnackbarStore.setState({ current: null });
    qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerNoteMutationDefaults(qc);
    qc.setQueryData(['notes'], [note]);
  });
  afterEach(() => {
    stopMediaOutbox();
    qc.clear();
    vi.unstubAllGlobals();
  });
  const shown = () => qc.getQueryData<FullNote[]>(['notes'])?.[0];
  const message = () => useSnackbarStore.getState().current?.message;

  it('is noticed by any request, and not by the ones left over from signing out', async () => {
    await expect(api('/api/labels')).rejects.toThrow('Unauthorized');
    expect(useSessionLost.getState().lost).toBe(true);

    sessionFound();
    sessionEnding();
    await expect(api('/api/labels')).rejects.toThrow('Unauthorized');
    expect(useSessionLost.getState().lost).toBe(false);
  });

  it('keeps what is written for the next sign-in, instead of taking it back', async () => {
    void new MutationObserver(qc, { mutationKey: [...noteMutationKeys.patchContent] })
      .mutate({ id: note.id, patch: { title: 'Typed after' } } as never)
      .catch(() => undefined);
    await vi.waitFor(() => expect(useSessionLost.getState().lost).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asked).toHaveLength(1);
    expect(shown()?.title).toBe('Typed after');
    expect(message()).toBeUndefined();
    // Still pending is what the outbox keeps on the device (local-persist).
    expect(qc.getMutationCache().getAll()[0]?.state.status).toBe('pending');
  });

  it('keeps a picture as well', async () => {
    // Another note: the writes of one go in line, and the test before left one waiting.
    const noteId = '01920000-0000-7000-8000-00000000e402';
    qc.setQueryData(['notes'], [{ ...note, id: noteId }]);
    const db = memoryAccountDb('u');
    await startMediaOutbox(qc, db);
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'dot.png', { type: 'image/png' });
    const size = { width: 1, height: 1 };
    const id = await enqueueMedia(qc, { noteId, kind: 'image', file, size });
    await vi.waitFor(() => expect(useSessionLost.getState().lost).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(shown()?.attachments.map((a) => a.id)).toEqual([id]);
    expect(await db.media.values()).toMatchObject([{ id, status: 'queued' }]);
    expect(message()).toBeUndefined();
  });
});
