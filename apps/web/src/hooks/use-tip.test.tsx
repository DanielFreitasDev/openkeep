// @vitest-environment happy-dom
import type { TipId } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { type ReactNode, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsQuery } from '../lib/queries.js';
import { useTipBand } from './use-tip.js';

const HOUR = 60 * 60_000;

function editors(dismissedTips: TipId[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(settingsQuery.queryKey, { dismissedTips } as never);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StrictMode>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </StrictMode>
  );
  const open = (initialProps = true) =>
    renderHook((isOpen: boolean) => useTipBand(isOpen), { wrapper, initialProps });
  return { open };
}

beforeEach(() => {
  // The page remembers its last band: each test starts long after the one before.
  vi.useFakeTimers({ now: (vi.isFakeTimers() ? Date.now() : 1_800_000_000_000) + 24 * HOUR });
});
afterEach(cleanup);

describe('useTipBand', () => {
  it('shows one band at a time in the page', () => {
    const { open } = editors();
    const note = open();
    const composer = open();
    act(() => note.result.current.raise('pin-notes'));
    act(() => note.result.current.raise('undo-redo'));
    act(() => composer.result.current.raise('list-indent'));
    expect(note.result.current.tip).toBe('pin-notes');
    expect(composer.result.current.tip).toBeNull();
  });

  it('has a different band wait an hour, and lets the same one back at once', () => {
    const { open } = editors();
    const first = open();
    act(() => first.result.current.raise('pin-notes'));
    first.unmount();

    const second = open();
    act(() => second.result.current.raise('undo-redo'));
    expect(second.result.current.tip).toBeNull();
    act(() => second.result.current.raise('pin-notes'));
    expect(second.result.current.tip).toBe('pin-notes');
    act(() => second.result.current.lower());

    vi.setSystemTime(Date.now() + HOUR - 1);
    act(() => second.result.current.raise('undo-redo'));
    expect(second.result.current.tip).toBeNull();
    vi.setSystemTime(Date.now() + 1);
    act(() => second.result.current.raise('undo-redo'));
    expect(second.result.current.tip).toBe('undo-redo');
  });

  it('takes the first tip the account has not put away', () => {
    const { open } = editors(['quick-labels']);
    const note = open();
    act(() => note.result.current.raise('quick-labels'));
    expect(note.result.current.tip).toBeNull();
    act(() => note.result.current.raise('quick-labels', 'pin-notes'));
    expect(note.result.current.tip).toBe('pin-notes');
  });

  it('goes with the composer it was in', () => {
    const { open } = editors();
    const composer = open();
    act(() => composer.result.current.raise('list-indent'));
    composer.rerender(false);
    composer.rerender(true);
    expect(composer.result.current.tip).toBeNull();
    act(() => composer.result.current.raise('list-indent'));
    expect(composer.result.current.tip).toBe('list-indent');
  });
});
