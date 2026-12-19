// @vitest-environment happy-dom
import type { AiStatus, UserSettings } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiErrorKey } from '../components/notes/AiReviewDialog.js';
import { ApiError } from '../lib/api.js';
import { useAi } from './use-ai.js';

const STATUS: AiStatus = { chat: true, embeddings: true, hosts: ['ai.example.com'] };

function setup(settings: Partial<UserSettings>, status: AiStatus = STATUS) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(status), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['settings'], { openkeepExtras: false, aiEnabled: false, ...settings });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { fetchMock, ...renderHook(() => useAi(), { wrapper }) };
}

afterEach(() => vi.unstubAllGlobals());

describe('useAi', () => {
  it('with extras off offers nothing and asks the server nothing', async () => {
    const { result, fetchMock } = setup({ openkeepExtras: false, aiEnabled: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toEqual({ offered: false, chat: false, embeddings: false, hosts: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('with extras on but no opt-in offers only the Settings switch', async () => {
    const { result } = setup({ openkeepExtras: true, aiEnabled: false });
    await waitFor(() => expect(result.current.offered).toBe(true));
    expect(result.current).toMatchObject({ chat: false, embeddings: false });
    expect(result.current.hosts).toEqual(['ai.example.com']);
  });

  it('opted in, follows what the instance configured', async () => {
    const { result } = setup(
      { openkeepExtras: true, aiEnabled: true },
      { chat: true, embeddings: false, hosts: ['h'] },
    );
    await waitFor(() => expect(result.current.chat).toBe(true));
    expect(result.current.embeddings).toBe(false);
  });

  it('offers nothing on an instance without a provider', async () => {
    const { result, fetchMock } = setup(
      { openkeepExtras: true, aiEnabled: true },
      { chat: false, embeddings: false, hosts: [] },
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(result.current).toEqual({ offered: false, chat: false, embeddings: false, hosts: [] });
  });
});

describe('aiErrorKey', () => {
  const problem = (code: string, status: number) =>
    new ApiError({ type: 'x', title: 't', status, code });

  it('names each provider failure in the reader’s words', () => {
    expect(aiErrorKey(problem('ai_timeout', 504))).toBe('errorTimeout');
    expect(aiErrorKey(problem('ai_unavailable', 502))).toBe('errorUnavailable');
    expect(aiErrorKey(problem('rate_limited', 429))).toBe('errorRateLimited');
    expect(aiErrorKey(problem('ai_not_enabled', 403))).toBe('errorDisabled');
    expect(aiErrorKey(new TypeError('offline'))).toBe('errorGeneric');
  });
});
