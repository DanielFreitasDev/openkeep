import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BRIEFLY_MS, SHOWN_MS, useSnackbarStore } from './snackbar.js';

const { show, dismiss, act, clearPassing } = useSnackbarStore.getState();
const message = () => useSnackbarStore.getState().current?.message;

describe('the passing snackbar', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    useSnackbarStore.setState({ current: null });
    vi.useRealTimers();
  });

  it('stays for ten seconds, or for as long as it was asked for', () => {
    show({ message: 'Note archived' });
    vi.advanceTimersByTime(SHOWN_MS - 1);
    expect(message()).toBe('Note archived');
    vi.advanceTimersByTime(1);
    expect(message()).toBeUndefined();

    show({ message: 'Action undone', durationMs: BRIEFLY_MS });
    vi.advanceTimersByTime(BRIEFLY_MS);
    expect(message()).toBeUndefined();
  });

  it.each<[string, () => void]>([
    ['its time is up', () => vi.advanceTimersByTime(SHOWN_MS)],
    ['it is closed', () => dismiss()],
    ['another one takes its place', () => show({ message: 'Note pinned' })],
    ['a title is typed in', clearPassing],
  ])('says that its action is no longer there once %s', (_when, go) => {
    const onAction = vi.fn();
    const onGone = vi.fn();
    show({ message: 'Note archived', actionLabel: 'Undo', onAction, onGone });
    go();
    expect(onGone).toHaveBeenCalledOnce();
    expect(onAction).not.toHaveBeenCalled();
  });

  it('goes with its action, which is then used and not gone', () => {
    const onAction = vi.fn(() => show({ message: 'Action undone' }));
    const onGone = vi.fn();
    show({ message: 'Note archived', actionLabel: 'Undo', onAction, onGone });
    act();
    expect(onAction).toHaveBeenCalledOnce();
    expect(message()).toBe('Action undone');
    vi.advanceTimersByTime(SHOWN_MS);
    expect(onGone).not.toHaveBeenCalled();
  });

  it('is not cleared away when it asked for longer', () => {
    show({ message: 'Call the plumber', durationMs: 60_000 });
    clearPassing();
    expect(message()).toBe('Call the plumber');
  });
});
