import { describe, expect, it, vi } from 'vitest';
import {
  createErrorReporter,
  installCrashReporting,
  NO_REPORTER,
  parseDsn,
  type SentryEvent,
} from './error-reporting.js';

const DSN = parseDsn('https://pubkey123@errors.example.com/7');

/** A fetch that records each envelope: [header, item header, event]. */
function recorder(respond: () => Response | Promise<Response> = () => new Response('{}')) {
  const calls: { url: string; headers: Record<string, string>; lines: unknown[] }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: init?.headers as Record<string, string>,
      lines: String(init?.body)
        .split('\n')
        .map((l) => JSON.parse(l)),
    });
    return respond();
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe('parseDsn', () => {
  it('derives the envelope endpoint from a Sentry DSN', () => {
    expect(DSN).toMatchObject({
      publicKey: 'pubkey123',
      projectId: '7',
      envelopeUrl: 'https://errors.example.com/api/7/envelope/',
    });
  });

  it('keeps a path prefix and a port (GlitchTip behind a sub-path)', () => {
    expect(parseDsn('http://k@10.0.0.5:8000/glitch/12').envelopeUrl).toBe(
      'http://10.0.0.5:8000/glitch/api/12/envelope/',
    );
  });

  it.each([
    ['not a url', /valid URL/],
    ['ftp://k@host/1', /http/],
    ['https://host/1', /public key/],
    ['https://k@host/', /project id/],
  ])('rejects %s with a readable reason', (dsn, message) => {
    expect(() => parseDsn(dsn)).toThrow(message);
  });
});

describe('createErrorReporter', () => {
  it('does nothing at all when disabled', async () => {
    expect(NO_REPORTER.enabled).toBe(false);
    NO_REPORTER.captureException(new Error('x'), { source: 'server' });
    NO_REPORTER.captureClientReport({ message: 'x' });
    await expect(NO_REPORTER.flush()).resolves.toBeUndefined();
  });

  it('posts a Sentry envelope with the key in the auth header', async () => {
    const { calls, fetchImpl } = recorder();
    const reporter = createErrorReporter(DSN, { environment: 'test', fetchImpl });
    reporter.captureException(new TypeError('boom'), {
      source: 'server',
      route: '/api/notes/:id',
      method: 'PATCH',
      status: 500,
    });
    await reporter.flush();

    expect(calls).toHaveLength(1);
    const call = calls[0];
    if (!call) throw new Error('nothing was sent');
    expect(call.url).toBe('https://errors.example.com/api/7/envelope/');
    expect(call.headers['x-sentry-auth']).toContain('sentry_key=pubkey123');
    const [header, item, event] = call.lines as [Record<string, string>, unknown, SentryEvent];
    expect(header?.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(item).toEqual({ type: 'event' });
    expect(event.exception.values[0]).toMatchObject({ type: 'TypeError', value: 'boom' });
    expect(event.request).toEqual({ method: 'PATCH', url: '/api/notes/:id' });
    expect(event.tags).toMatchObject({ source: 'server', status: '500' });
    expect(event.environment).toBe('test');
  });

  it('scrubs the message, the stack paths and the route before they leave', async () => {
    const { calls, fetchImpl } = recorder();
    const reporter = createErrorReporter(DSN, { environment: 'test', fetchImpl });
    const err = new Error(
      'bad row for ana@example.com: "my private note text" token=s3cr3t Bearer okp_abcdef123456',
    );
    err.stack = `Error: x\n    at run (/home/ana/openkeep/apps/server/src/jobs/index.ts:10:3)`;
    reporter.captureException(err, {
      source: 'server',
      route: '/api/search/ana@example.com?q=secret words',
    });
    await reporter.flush();

    const sent = JSON.stringify(calls[0]?.lines);
    expect(sent).not.toContain('ana@example.com');
    expect(sent).not.toContain('s3cr3t');
    expect(sent).not.toContain('okp_abcdef123456');
    expect(sent).not.toContain('secret words');
    expect(sent).not.toContain('/home/ana');
    expect(sent).toContain('src/jobs/index.ts');
  });

  it("reports an ORM failure by the database's own message, never the statement and params", async () => {
    const { calls, fetchImpl } = recorder();
    const reporter = createErrorReporter(DSN, { environment: 'test', fetchImpl });
    const cause = Object.assign(new Error('duplicate key value violates unique constraint "x"'), {
      code: '23505',
    });
    const err = new Error(
      'Failed query: insert into "notes" ("title") values ($1)\nparams: my diary: I met Ana',
      { cause },
    );
    reporter.captureException(err, { source: 'server' });
    await reporter.flush();

    const sent = JSON.stringify(calls[0]?.lines);
    expect(sent).toContain('Database query failed (23505)');
    expect(sent).not.toContain('my diary');
    expect(sent).not.toContain('insert into');
  });

  it('carries a client report as a javascript event with a route shape only', async () => {
    const { calls, fetchImpl } = recorder();
    const reporter = createErrorReporter(DSN, { environment: 'test', fetchImpl });
    reporter.captureClientReport({
      name: 'TypeError',
      message: 'x is not a function (note 0190a8f2-1c3b-7d4e-8f50-123456789abc)',
      stack: 'render@https://keep.example.com/assets/index-Ab12.js:1:2',
      route: 'https://keep.example.com/label/0190a8f2-1c3b-7d4e-8f50-123456789abc?q=x',
      kind: 'error',
    });
    await reporter.flush();
    const event = calls[0]?.lines[2] as SentryEvent;
    expect(event.platform).toBe('javascript');
    expect(event.request?.url).toBe('/label/:id');
    expect(event.exception.values[0]?.value).toBe('x is not a function (note [id])');
    expect(event.tags.source).toBe('client');
  });

  it('sends one event for a repeating error, and caps the rate', async () => {
    const { calls, fetchImpl } = recorder();
    const reporter = createErrorReporter(DSN, {
      environment: 'test',
      fetchImpl,
      maxPerMinute: 3,
    });
    for (let i = 0; i < 20; i++) reporter.captureException(new Error('same'), { source: 'server' });
    for (let i = 0; i < 20; i++) {
      reporter.captureException(new Error(`distinct ${'word '.repeat(i)}`), { source: 'server' });
    }
    await reporter.flush();
    expect(calls).toHaveLength(3);
  });

  it('never throws and warns once when the endpoint is down, slow or refuses', async () => {
    const onFailure = vi.fn();
    const down = createErrorReporter(DSN, {
      environment: 'test',
      onFailure,
      fetchImpl: (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch,
    });
    down.captureException(new Error('a'), { source: 'server' });
    down.captureException(new Error('b'), { source: 'server' });
    await expect(down.flush()).resolves.toBeUndefined();
    expect(onFailure).toHaveBeenCalledTimes(1);

    const refused = createErrorReporter(DSN, {
      environment: 'test',
      onFailure,
      fetchImpl: (async () => new Response('no', { status: 403 })) as typeof fetch,
    });
    refused.captureException(new Error('c'), { source: 'server' });
    await refused.flush();
    expect(onFailure).toHaveBeenLastCalledWith('the endpoint answered 403');

    // A reporter whose own sender throws synchronously is still harmless.
    const broken = createErrorReporter(DSN, {
      environment: 'test',
      fetchImpl: (() => {
        throw new Error('sync');
      }) as unknown as typeof fetch,
    });
    expect(() => broken.captureException(new Error('d'), { source: 'job' })).not.toThrow();
    await broken.flush();
  });

  it('gives up on a hung endpoint at the send timeout, and flush respects its own limit', async () => {
    const reporter = createErrorReporter(DSN, {
      environment: 'test',
      sendTimeoutMs: 50,
      fetchImpl: ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })) as unknown as typeof fetch,
    });
    reporter.captureException(new Error('hang'), { source: 'server' });
    const started = Date.now();
    await reporter.flush(1000);
    expect(Date.now() - started).toBeLessThan(900);
  });

  it('reports a thrown non-error value without choking', async () => {
    const { calls, fetchImpl } = recorder();
    const reporter = createErrorReporter(DSN, { environment: 'test', fetchImpl });
    reporter.captureException('just a string for ana@example.com', { source: 'process' });
    await reporter.flush();
    expect(JSON.stringify(calls[0]?.lines)).toContain('NonError');
    expect(JSON.stringify(calls[0]?.lines)).not.toContain('ana@example.com');
  });
});

describe('installCrashReporting', () => {
  function fakeProcess() {
    const listeners = new Map<string, (reason: unknown) => void>();
    return {
      listeners,
      on: (event: string, listener: (reason: unknown) => void) => {
        listeners.set(event, listener);
      },
    };
  }

  it('installs nothing when reporting is off, leaving Node’s default crash behaviour alone', () => {
    const proc = fakeProcess();
    installCrashReporting(NO_REPORTER, { fatal: () => {} }, proc);
    expect(proc.listeners.size).toBe(0);
  });

  it('reports an uncaught exception and a rejection, then exits with status 1', async () => {
    const { calls, fetchImpl } = recorder();
    const reporter = createErrorReporter(DSN, { environment: 'test', fetchImpl });
    const proc = fakeProcess();
    const exit = vi.fn();
    const fatal = vi.fn();
    installCrashReporting(reporter, { fatal }, proc, exit);

    proc.listeners.get('uncaughtException')?.(new RangeError('the heap is full'));
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(calls).toHaveLength(1);
    const crashed = calls[0]?.lines[2] as SentryEvent | undefined;
    expect(crashed?.tags).toMatchObject({ source: 'process' });
    expect(fatal).toHaveBeenCalledTimes(1);

    proc.listeners.get('unhandledRejection')?.(new Error('nobody caught me'));
    await vi.waitFor(() => expect(exit).toHaveBeenCalledTimes(2));
    expect(calls).toHaveLength(2);
  });

  it('still exits when the endpoint is down', async () => {
    const reporter = createErrorReporter(DSN, {
      environment: 'test',
      fetchImpl: (async () => {
        throw new Error('down');
      }) as unknown as typeof fetch,
    });
    const proc = fakeProcess();
    const exit = vi.fn();
    installCrashReporting(reporter, { fatal: () => {} }, proc, exit);
    proc.listeners.get('uncaughtException')?.(new Error('x'));
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
  });
});
