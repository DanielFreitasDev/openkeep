// @vitest-environment happy-dom
import type { FullNote } from '@openkeep/shared';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { ApiError } from '../lib/api.js';
import { memoryAccountDb } from '../lib/local-db.js';
import { enqueueMedia, startMediaOutbox, stopMediaOutbox } from '../lib/media-outbox.js';
import { notesQuery } from '../lib/notes-api.js';
import { applyNotesOverlays } from '../lib/notes-overlay.js';
import { takeHeldRemovals } from '../lib/removals.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useAttachmentMutations } from './use-attachment-mutations.js';

const deleteAttachmentApi = vi.hoisted(() => vi.fn<(id: string) => Promise<undefined>>());
vi.mock('../lib/attachments-api.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  deleteAttachmentApi,
}));

const note = (...ids: string[]) =>
  ({ id: 'n1', attachments: ids.map((id) => ({ id, kind: 'image' })) }) as unknown as FullNote;

let qc: QueryClient;
const onNote = () => qc.getQueryData(notesQuery.queryKey)?.[0]?.attachments.map((a) => a.id);
/** What a refetch would leave on the screen. */
const afterRefetch = (...ids: string[]) =>
  applyNotesOverlays([note(...ids)], qc)[0]?.attachments.map((a) => a.id);
const { act: press, dismiss } = useSnackbarStore.getState();

/** Keep's Undo of a removal: until that offer goes, the server hears nothing of it. */
describe('removeWithUndo', () => {
  let removeWithUndo: ReturnType<typeof useAttachmentMutations>['removeWithUndo'];
  beforeEach(async () => {
    await initI18n('en');
    deleteAttachmentApi.mockResolvedValue(undefined);
    qc = new QueryClient({ defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } } });
    qc.setQueryData(notesQuery.queryKey, [note('a', 'b', 'c')]);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    removeWithUndo = renderHook(() => useAttachmentMutations(), { wrapper }).result.current
      .removeWithUndo;
  });
  afterEach(() => {
    act(() => useSnackbarStore.setState({ current: null, standing: [] }));
    takeHeldRemovals();
    cleanup();
    qc.clear();
    deleteAttachmentApi.mockReset();
  });

  it('puts it back in its place, among what came meanwhile, and says that it is back', () => {
    const onBack = vi.fn();
    act(() => removeWithUndo('n1', ['b'], 'Image deleted', onBack));
    expect(onNote()).toEqual(['a', 'c']);
    expect(afterRefetch('a', 'b', 'c')).toEqual(['a', 'c']);

    qc.setQueryData(notesQuery.queryKey, [note('a', 'c', 'new')]);
    act(() => press());
    expect(onNote()).toEqual(['a', 'b', 'c', 'new']);
    expect(afterRefetch('a', 'b', 'c')).toEqual(['a', 'b', 'c']);
    expect(onBack).toHaveBeenCalledOnce();
    expect(deleteAttachmentApi).not.toHaveBeenCalled();
  });

  it('tells the server once the offer is gone, and stays off the note until it has answered', async () => {
    let answer: (v: undefined) => void = () => {};
    deleteAttachmentApi.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    act(() => removeWithUndo('n1', ['b'], 'Image deleted'));
    expect(deleteAttachmentApi).not.toHaveBeenCalled();
    act(() => dismiss());
    await waitFor(() => expect(deleteAttachmentApi).toHaveBeenCalledWith('b'));
    expect(afterRefetch('a', 'b', 'c')).toEqual(['a', 'c']);
    await act(async () => answer(undefined));
    await waitFor(() => expect(afterRefetch('a', 'b', 'c')).toEqual(['a', 'b', 'c']));
  });

  it('comes back with the server’s copy when the deletion is refused', async () => {
    deleteAttachmentApi.mockRejectedValue(
      new ApiError({ type: 'about:blank', title: 'No', status: 403, code: 'forbidden' }),
    );
    act(() => removeWithUndo('n1', ['b'], 'Image deleted'));
    act(() => dismiss());
    await waitFor(() => expect(afterRefetch('a', 'b', 'c')).toEqual(['a', 'b', 'c']));
  });

  it('leaves nothing on the device of a picture still to be sent, until Undo', async () => {
    const db = memoryAccountDb('u');
    await startMediaOutbox(qc, db);
    onlineManager.setOnline(false);
    const file = new File(['png'], 'dot.png', { type: 'image/png' });
    const size = { width: 1, height: 1 };
    const id = await enqueueMedia(qc, { noteId: 'n1', kind: 'image', file, size });
    // A page closed now must not find it at the next start.
    act(() => removeWithUndo('n1', [id], 'Image deleted'));
    await waitFor(async () => expect(await db.media.values()).toEqual([]));
    act(() => press());
    await waitFor(async () => expect(await db.media.values()).toHaveLength(1));
    expect(onNote()).toContain(id);
    stopMediaOutbox();
    onlineManager.setOnline(true);
  });

  it('has nothing left to send when the page took it along on its way out', () => {
    act(() => removeWithUndo('n1', ['b', 'c'], 'Image deleted'));
    expect(takeHeldRemovals()).toEqual(['b', 'c']);
    act(() => dismiss());
    expect(deleteAttachmentApi).not.toHaveBeenCalled();
  });
});
