// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../i18n/index.js';
import { useAnnouncerStore } from '../stores/announcer.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { SnackbarHost } from './SnackbarHost.js';

let outage: 'network' | 'server' | null = null;
const listeners = new Set<() => void>();
vi.mock('../lib/connection.js', () => ({
  connection: {
    isOnline: () => outage === null,
    outage: () => outage,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  },
}));

const setOutage = (next: typeof outage) =>
  act(() => {
    outage = next;
    for (const listener of listeners) listener();
  });
const setOnline = (next: boolean) => setOutage(next ? null : 'network');
const show = (message: string) => act(() => useSnackbarStore.getState().show({ message }));
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

/** Every snackbar in the page, top to bottom; the ones on their way out marked. */
const stack = () =>
  [...document.querySelectorAll('output')].map(
    (o) => `${o.textContent?.trim()}${o.hasAttribute('data-leaving') ? ' (leaving)' : ''}`,
  );
const OFFLINE = 'You’re offline. Some functionality may be unavailable.';

/** Keep's snackbars: how they stack, how they leave, and the offline notice among them. */
describe('SnackbarHost', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    outage = null;
    useAnnouncerStore.setState({ current: null });
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources,
      lng: 'en',
      defaultNS: 'common',
      interpolation: { escapeValue: false },
    });
    render(
      <I18nextProvider i18n={i18n}>
        <SnackbarHost />
      </I18nextProvider>,
    );
  });
  afterEach(() => {
    act(() => useSnackbarStore.setState({ current: null, standing: [] }));
    cleanup();
    vi.useRealTimers();
  });

  it('brings a new one in above the one it replaces, which leaves in 218ms', () => {
    show('Note archived');
    expect(stack()).toEqual(['Note archived']);
    show('Action undone');
    expect(stack()).toEqual(['Action undone', 'Note archived (leaving)']);
    pass(217);
    expect(stack()).toHaveLength(2);
    pass(1);
    expect(stack()).toEqual(['Action undone']);
  });

  it('leaves nothing to click or to hear in the one that is going', () => {
    show('Note archived');
    show('Action undone');
    const going = document.querySelector('output[data-leaving]');
    expect(going?.hasAttribute('inert')).toBe(true);
    expect(going?.getAttribute('aria-hidden')).toBe('true');
    expect(going?.hasAttribute('aria-live')).toBe(false);
    expect(screen.getAllByRole('button', { name: 'Dismiss' })).toHaveLength(1);
  });

  it('keeps the offline notice up for as long as the connection is gone, and says it once', () => {
    setOnline(false);
    pass(60_000);
    expect(stack()).toEqual([OFFLINE]);
    const said = useAnnouncerStore.getState().current;
    expect(said?.text).toBe(OFFLINE);
    show('Note archived');
    expect(stack()).toEqual(['Note archived', `${OFFLINE} (leaving)`]);
    pass(10_000);
    pass(218);
    expect(stack()).toEqual([OFFLINE]);
    expect(useAnnouncerStore.getState().current).toBe(said);
    setOnline(true);
    expect(stack()).toEqual([`${OFFLINE} (leaving)`]);
    pass(218);
    expect(stack()).toEqual([]);
  });

  it('stays ten seconds, and "Action undone" five', () => {
    act(() =>
      useSnackbarStore
        .getState()
        .show({ message: 'Note archived', actionLabel: 'Undo', onAction: () => {} }),
    );
    pass(9_999);
    expect(stack()).toEqual(['Note archivedUndo']);
    act(() => screen.getByRole('button', { name: 'Undo' }).click());
    expect(stack()).toEqual(['Action undone', 'Note archivedUndo (leaving)']);
    pass(4_999);
    expect(stack()).toEqual(['Action undone']);
    pass(1);
    pass(218);
    expect(stack()).toEqual([]);
  });

  it('keeps a standing notice under the passing ones, rewritten in place, until it is taken down', () => {
    const { stand } = useSnackbarStore.getState();
    act(() => stand('title', { message: '2 characters left', quiet: true }));
    const node = document.querySelector('output');
    show('Note archived');
    expect(stack()).toEqual(['Note archived', '2 characters left']);
    act(() => stand('title', { message: '1 character left', quiet: true }));
    expect(stack()).toEqual(['Note archived', '1 character left']);
    pass(60_000);
    pass(218);
    expect(stack()).toEqual(['1 character left']);
    expect(document.querySelector('output')).toBe(node);
    // It counts while one types: whoever put it up says it, once.
    expect(node?.getAttribute('aria-live')).toBe('off');
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    // With a notice up, word of the lost connection waits (Keep).
    setOnline(false);
    expect(stack()).toEqual(['1 character left']);
    act(() => stand('title', null));
    expect(stack()).toEqual(['1 character left (leaving)', OFFLINE]);
  });

  it('turns "Copying…" into its outcome, and closes with its ×', () => {
    const { stand } = useSnackbarStore.getState();
    act(() => stand('doc', { message: 'Copying to Google Docs', busy: true, closable: true }));
    expect(document.querySelector('.keep-spinner')).not.toBeNull();
    act(() => stand('doc', { message: 'Copied to Google Docs', closable: true }));
    expect(document.querySelector('.keep-spinner')).toBeNull();
    expect(stack()).toEqual(['Copied to Google Docs']);
    act(() => screen.getByRole('button', { name: 'Dismiss' }).click());
    expect(stack()).toEqual(['Copied to Google Docs (leaving)']);
    expect(useSnackbarStore.getState().standing).toEqual([]);
  });

  it('offers to load the page again when it is the server that does not answer', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    setOutage('server');
    expect(stack()).toEqual(['Can’t connect right now. Try again later.Reload']);
    expect(useAnnouncerStore.getState().current?.text).toBe(
      'Can’t connect right now. Try again later.',
    );
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    act(() => screen.getByRole('button', { name: 'Reload' }).click());
    expect(reload).toHaveBeenCalledOnce();

    // The network goes as well: the other notice takes its place.
    setOutage('network');
    pass(218);
    expect(stack()).toEqual([OFFLINE]);
    vi.unstubAllGlobals();
  });

  it('leaves what is about a drawing afloat in its card to the host in that card', () => {
    const { stand } = useSnackbarStore.getState();
    act(() => stand('stylus', { message: 'Stylus detected', inCard: true }));
    act(() => stand('title', { message: '2 characters left' }));
    expect(stack()).toEqual(['2 characters left']);
    cleanup();
    render(<SnackbarHost inCard />);
    // Nor does the card repeat what the page says.
    show('Note archived');
    setOnline(false);
    expect(stack()).toEqual(['Stylus detected']);
  });

  it('never shows the notice twice when the connection drops again while it leaves', () => {
    setOnline(false);
    setOnline(true);
    pass(100);
    setOnline(false);
    expect(stack()).toEqual([OFFLINE]);
    pass(500);
    expect(stack()).toEqual([OFFLINE]);
  });
});
