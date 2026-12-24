// @vitest-environment happy-dom
import { LIMITS } from '@openkeep/shared';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createInstance } from 'i18next';
import type { ReactNode } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../i18n/index.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useLimitNotices } from './use-limit-notices.js';

const i18n = createInstance();
const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
);
const notices = () =>
  useSnackbarStore
    .getState()
    .standing.map((s) => `${s.message}${s.actionLabel ? ` [${s.actionLabel}]` : ''}`);
const press = () => act(() => useSnackbarStore.getState().standing[0]?.onAction?.());

/** Keep's notices for a note that is running out of room (MATRIX LIM-01). */
describe('useLimitNotices', () => {
  const announce = vi.fn();
  const copyToGoogleDocs = vi.fn();
  const deleteChecked = vi.fn();
  const open = (google = true) =>
    renderHook(
      () =>
        useLimitNotices({
          copyToGoogleDocs: google ? copyToGoogleDocs : undefined,
          deleteChecked,
          announce,
        }),
      { wrapper },
    );

  beforeEach(async () => {
    vi.clearAllMocks();
    useSnackbarStore.setState({ current: null, standing: [] });
    await i18n
      .use(initReactI18next)
      .init({ resources, lng: 'en', defaultNS: 'common', interpolation: { escapeValue: false } });
  });
  afterEach(cleanup);

  it('counts down the last hundred characters of the title, and says it once', () => {
    const { result } = open();
    const title = (length: number) => act(() => result.current.title(length));
    title(LIMITS.noteTitleMax - 101);
    expect(notices()).toEqual([]);
    title(LIMITS.noteTitleMax - 100);
    expect(notices()).toEqual(['100 characters left [Copy to Google Docs]']);
    title(LIMITS.noteTitleMax - 1);
    expect(notices()).toEqual(['1 character left [Copy to Google Docs]']);
    title(LIMITS.noteTitleMax);
    expect(notices()).toEqual(['0 characters left [Copy to Google Docs]']);
    expect(announce.mock.calls).toEqual([['100 characters left']]);
    title(20);
    expect(notices()).toEqual([]);
  });

  it('keeps the title\u2019s notice only while the title has the caret, and says it again on return', () => {
    const { result } = open();
    const { show } = useSnackbarStore.getState();
    const caret = (length: number | null) => act(() => result.current.titleCaret(length));
    caret(20);
    expect(notices()).toEqual([]);
    act(() => show({ message: 'Note archived' }));
    caret(LIMITS.noteTitleMax - 3);
    expect(notices()).toEqual(['3 characters left [Copy to Google Docs]']);
    // Only typing takes an ordinary message down.
    expect(useSnackbarStore.getState().current?.message).toBe('Note archived');
    caret(null);
    expect(notices()).toEqual([]);
    caret(LIMITS.noteTitleMax);
    expect(notices()).toEqual(['0 characters left [Copy to Google Docs]']);
    expect(announce.mock.calls).toEqual([['3 characters left'], ['0 characters left']]);
  });

  it('offers the copy once, and only where there is a Google integration', () => {
    const { result, unmount } = open();
    act(() => result.current.text(true));
    expect(notices()).toEqual(['0 characters left [Copy to Google Docs]']);
    press();
    expect(copyToGoogleDocs).toHaveBeenCalledTimes(1);
    expect(notices()).toEqual(['0 characters left']);
    act(() => result.current.text(false));
    expect(notices()).toEqual([]);
    unmount();

    const other = open(false);
    act(() => other.result.current.text(true));
    expect(notices()).toEqual(['0 characters left']);
  });

  it('offers to delete the ticked items of a full list', () => {
    const { result } = open();
    const items = (count: number, ticked: boolean) =>
      act(() => result.current.items(count, ticked));
    items(LIMITS.itemsPerNoteMax - 1, true);
    expect(notices()).toEqual([]);
    items(LIMITS.itemsPerNoteMax, false);
    expect(notices()).toEqual(['0 list items left']);
    items(LIMITS.itemsPerNoteMax, true);
    expect(notices()).toEqual(['0 list items left [Delete checked items]']);
    press();
    expect(deleteChecked).toHaveBeenCalledTimes(1);
    items(3, false);
    expect(notices()).toEqual([]);
  });

  it('takes an ordinary message down when the title is typed in, not a reminder', () => {
    const { result } = open();
    const { show } = useSnackbarStore.getState();
    act(() => show({ message: 'Note archived' }));
    act(() => result.current.title(3));
    expect(useSnackbarStore.getState().current).toBeNull();
    act(() => show({ message: 'Reminder', durationMs: 15_000 }));
    act(() => result.current.title(4));
    expect(useSnackbarStore.getState().current?.message).toBe('Reminder');
  });

  it('goes away with the note it is about', () => {
    const { result, unmount } = open();
    act(() => result.current.text(true));
    act(() => result.current.items(LIMITS.itemsPerNoteMax, false));
    expect(notices()).toHaveLength(2);
    unmount();
    expect(notices()).toEqual([]);
  });
});
