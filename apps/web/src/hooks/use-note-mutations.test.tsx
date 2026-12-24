// @vitest-environment happy-dom
import type { FullNote } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { createInstance } from 'i18next';
import type { ReactNode } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../i18n/index.js';
import * as notesApi from '../lib/notes-api.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useNoteMutations } from './use-note-mutations.js';

vi.mock('../lib/notes-api.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/notes-api.js')>()),
  mergeNotes: vi.fn(),
}));

describe('merging notes', () => {
  beforeEach(() => {
    useSnackbarStore.setState({ current: null });
  });

  it('says how many were merged even when the bar that asked has gone', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const note = (id: string) => ({ id, title: id }) as FullNote;
    qc.setQueryData(notesApi.notesQuery.queryKey, [note('a'), note('b')]);
    let answer: (merged: FullNote) => void = () => undefined;
    vi.mocked(notesApi.mergeNotes).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources,
      lng: 'en',
      defaultNS: 'common',
      interpolation: { escapeValue: false },
    });
    const { result, unmount } = renderHook(() => useNoteMutations(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>
          <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
        </QueryClientProvider>
      ),
    });

    act(() => result.current.mergeWithToast(['a', 'b']));
    // The selection goes with the click, and the bar with the selection.
    unmount();
    await act(async () => {
      answer(note('a'));
      await new Promise((done) => setTimeout(done, 5));
    });

    expect(useSnackbarStore.getState().current?.message).toBe('2 notes merged');
  });
});
