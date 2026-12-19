import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClientReporter, createPageReporter } from './error-reporting.js';

function setup(allowed = true) {
  const sent: Record<string, string>[] = [];
  const report = createClientReporter({
    allowed: async () => allowed,
    send: async (body) => {
      sent.push(body);
    },
    route: () => '/label/0190a8f2-1c3b-7d4e-8f50-123456789abc?q=secret',
  });
  return { report, sent };
}

describe('createClientReporter', () => {
  it('sends a scrubbed report with the route shape', async () => {
    const { report, sent } = setup();
    const err = new TypeError('cannot read "my private note" of ana@example.com');
    err.stack =
      'TypeError: x\n    at render (https://keep.example.com/assets/index-Ab12.js?v=1:1:2)';
    expect(await report(err, 'error')).toBe(true);
    expect(sent).toHaveLength(1);
    const body = JSON.stringify(sent[0]);
    expect(sent[0]).toMatchObject({ name: 'TypeError', kind: 'error', route: '/label/:id' });
    expect(body).not.toContain('ana@example.com');
    expect(body).not.toContain('my private note');
    expect(body).not.toContain('secret');
    expect(body).not.toContain('?v=1');
  });

  it('sends nothing when the instance or the account does not allow it', async () => {
    const { report, sent } = setup(false);
    expect(await report(new Error('boom'), 'error')).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it('drops noise, repeats and anything past five reports', async () => {
    const { report, sent } = setup();
    expect(await report(new Error('Script error.'), 'error')).toBe(false);
    expect(await report(new Error('ResizeObserver loop completed'), 'error')).toBe(false);
    const repeating = new Error('same');
    expect(await report(repeating, 'error')).toBe(true);
    expect(await report(repeating, 'error')).toBe(false);
    for (let i = 0; i < 10; i++) await report(new Error(`distinct ${'a '.repeat(i + 1)}`), 'react');
    expect(sent).toHaveLength(5);
  });

  it('takes a rejection that is not an Error', async () => {
    const { report, sent } = setup();
    expect(await report('plain string reason', 'unhandledrejection')).toBe(true);
    expect(sent[0]?.message).toBe('plain string reason');
  });

  it('swallows a failing sender', async () => {
    const report = createClientReporter({
      allowed: async () => true,
      send: async () => {
        throw new Error('network down');
      },
      route: () => '/',
    });
    await expect(report(new Error('x'), 'error')).resolves.toBe(false);
  });
});

describe('createPageReporter', () => {
  afterEach(() => vi.unstubAllGlobals());

  function page(meta: unknown, settings?: unknown) {
    const calls: { url: string; init?: RequestInit }[] = [];
    // Keep's address for the search screen; the report names the router's path.
    vi.stubGlobal('window', {
      location: { pathname: '/', search: '', hash: '#search' },
      history: { state: null },
    });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, ...(init ? { init } : {}) });
      if (url === '/api/meta') return new Response(JSON.stringify(meta));
      return new Response(null, { status: 204 });
    });
    const qc = new QueryClient();
    if (settings) qc.setQueryData(['settings'], settings);
    return { report: createPageReporter(qc), calls };
  }

  it('asks the instance first and sends nothing when no endpoint is configured', async () => {
    const { report, calls } = page({ errorReporting: false });
    expect(await report(new Error('boom'), 'error')).toBe(false);
    expect(calls.map((c) => c.url)).toEqual(['/api/meta']);
  });

  it('posts to the instance when reporting is on', async () => {
    const { report, calls } = page({ errorReporting: true });
    expect(await report(new Error('boom'), 'error')).toBe(true);
    expect(calls.map((c) => c.url)).toEqual(['/api/meta', '/api/client-errors']);
    expect(JSON.parse(String(calls[1]?.init?.body))).toMatchObject({
      message: 'boom',
      route: '/search',
    });
  });

  it('sends nothing for an account with OpenKeep extras off', async () => {
    const { report, calls } = page({ errorReporting: true }, { openkeepExtras: false });
    expect(await report(new Error('boom'), 'error')).toBe(false);
    expect(calls.map((c) => c.url)).toEqual(['/api/meta']);
  });

  it('honours the account opting out without even asking the instance twice', async () => {
    const { report, calls } = page({ errorReporting: true }, { errorReports: false });
    expect(await report(new Error('boom'), 'error')).toBe(false);
    expect(calls.map((c) => c.url)).toEqual(['/api/meta']);
  });
});
