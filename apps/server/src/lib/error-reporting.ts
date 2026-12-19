import { randomBytes } from 'node:crypto';
import { APP_VERSION, scrubRoute, scrubStack, scrubText } from '@openkeep/shared';

/**
 * Optional crash reporting to a Sentry-compatible endpoint (Sentry, or the
 * self-hosted GlitchTip). Off unless the operator sets `ERROR_REPORTING_DSN`:
 * with no DSN there is no reporter at all — no timer, no socket, no request.
 *
 * It is a small envelope sender rather than an SDK (DECISIONS #65): the SDKs
 * instrument the HTTP client and the database driver and attach request
 * bodies, headers and breadcrumbs by default, which is exactly the surface a
 * notes app must keep closed. Here an event is built from scratch out of a
 * short allow-list — error class, scrubbed message, scrubbed stack, route
 * template, status — so there is nothing to forget to switch off.
 */

export interface ParsedDsn {
  /** The original string, as the operator wrote it. */
  dsn: string;
  publicKey: string;
  projectId: string;
  /** `https://host/api/<project>/envelope/` */
  envelopeUrl: string;
}

/**
 * `https://<key>@host[:port][/prefix]/<project>` → where to POST. Throws a
 * readable error for anything that cannot be a Sentry DSN, so a typo fails the
 * boot instead of silently reporting nowhere.
 */
export function parseDsn(dsn: string): ParsedDsn {
  let url: URL;
  try {
    url = new URL(dsn);
  } catch {
    throw new Error('ERROR_REPORTING_DSN is not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('ERROR_REPORTING_DSN must start with http:// or https://');
  }
  if (url.username === '') {
    throw new Error('ERROR_REPORTING_DSN needs the public key before the @ (https://KEY@host/ID)');
  }
  const segments = url.pathname.split('/').filter((s) => s !== '');
  const projectId = segments.pop();
  if (projectId === undefined || !/^[\w-]+$/.test(projectId)) {
    throw new Error('ERROR_REPORTING_DSN needs a project id as its last path segment');
  }
  const prefix = segments.length > 0 ? `/${segments.join('/')}` : '';
  return {
    dsn,
    publicKey: decodeURIComponent(url.username),
    projectId,
    envelopeUrl: `${url.protocol}//${url.host}${prefix}/api/${projectId}/envelope/`,
  };
}

/** The event as it goes on the wire — the whole allow-list, nothing else is ever added. */
export interface SentryEvent {
  event_id: string;
  timestamp: number;
  level: 'error';
  release: string;
  environment: string;
  platform: 'node' | 'javascript';
  exception: {
    values: {
      type: string;
      value: string;
      stacktrace?: { frames: { filename: string; function?: string; lineno: number }[] };
    }[];
  };
  tags: Record<string, string>;
  request?: { method?: string; url: string };
  /** Never set: no user, no IP, no cookies, no breadcrumbs. */
  user?: undefined;
}

export type ErrorSource = 'server' | 'job' | 'process' | 'client';

export interface CaptureContext {
  source: ErrorSource;
  /** Route template (`/api/notes/:id`), never the URL actually requested. */
  route?: string;
  method?: string;
  status?: number;
  /** Queue name for a background job. */
  queue?: string;
  /** For a browser report: which handler caught it. */
  kind?: string;
}

/** What a browser sends (already scrubbed once there, and scrubbed again here). */
export interface ClientReport {
  name?: string | undefined;
  message: string;
  stack?: string | undefined;
  route?: string | undefined;
  kind?: string | undefined;
}

export interface ErrorReporter {
  readonly enabled: boolean;
  captureException(err: unknown, ctx: CaptureContext): void;
  captureClientReport(report: ClientReport): void;
  /** Resolves when everything queued has been sent or given up on. Never rejects. */
  flush(timeoutMs?: number): Promise<void>;
}

/** The reporter of an instance with no DSN: every method does nothing. */
export const NO_REPORTER: ErrorReporter = {
  enabled: false,
  captureException: () => {},
  captureClientReport: () => {},
  flush: async () => {},
};

export interface ReporterOptions {
  environment: string;
  /** Called (throttled) when the endpoint cannot be reached; the app carries on. */
  onFailure?: (reason: string) => void;
  /** Test seam. */
  fetchImpl?: typeof fetch;
  /** Events accepted per minute; the rest are dropped. */
  maxPerMinute?: number;
  /** How long a send may take before it is abandoned. */
  sendTimeoutMs?: number;
  now?: () => number;
}

const MAX_IN_FLIGHT = 8;
const DEDUPE_WINDOW_MS = 60_000;
const FAILURE_NOTICE_EVERY_MS = 5 * 60_000;

/**
 * The message of an ORM/driver error carries the statement and its
 * parameters; the cause is the database's own, which names the constraint or
 * the code and nothing else. Report the cause's message instead.
 */
function describe(err: unknown): { type: string; value: string; stack: string } {
  if (!(err instanceof Error))
    return { type: 'NonError', value: scrubText(String(err)), stack: '' };
  const cause = err.cause instanceof Error ? err.cause : undefined;
  const wrapsQuery = err.message.startsWith('Failed query:') && cause !== undefined;
  const code = (cause as { code?: unknown } | undefined)?.code;
  const value = wrapsQuery
    ? `Database query failed${typeof code === 'string' ? ` (${code})` : ''}: ${cause.message}`
    : err.message;
  return {
    type: scrubText(err.name || 'Error', 100),
    value: scrubText(value),
    stack: err.stack ?? '',
  };
}

export function createErrorReporter(dsn: ParsedDsn, opts: ReporterOptions): ErrorReporter {
  const send = opts.fetchImpl ?? fetch;
  const now = opts.now ?? Date.now;
  const maxPerMinute = opts.maxPerMinute ?? 30;
  const sendTimeoutMs = opts.sendTimeoutMs ?? 5000;
  const pending = new Set<Promise<void>>();
  const recent = new Map<string, number>();
  let windowStart = now();
  let windowCount = 0;
  let lastFailureNotice = 0;

  const notice = (reason: string) => {
    if (now() - lastFailureNotice < FAILURE_NOTICE_EVERY_MS) return;
    lastFailureNotice = now();
    try {
      opts.onFailure?.(reason);
    } catch {
      // reporting about reporting must not throw either
    }
  };

  /** One event out the door, or quietly dropped. Nothing here can throw. */
  const enqueue = (event: Record<string, unknown>, fingerprint: string) => {
    const t = now();
    if (t - windowStart >= 60_000) {
      windowStart = t;
      windowCount = 0;
    }
    if (windowCount >= maxPerMinute || pending.size >= MAX_IN_FLIGHT) return;
    const seen = recent.get(fingerprint);
    if (seen !== undefined && t - seen < DEDUPE_WINDOW_MS) return;
    recent.set(fingerprint, t);
    if (recent.size > 200) {
      for (const [key, at] of recent) if (t - at >= DEDUPE_WINDOW_MS) recent.delete(key);
    }
    windowCount++;

    const eventId = randomBytes(16).toString('hex');
    const body = [
      JSON.stringify({ event_id: eventId, sent_at: new Date(t).toISOString(), dsn: dsn.dsn }),
      JSON.stringify({ type: 'event' }),
      JSON.stringify({
        event_id: eventId,
        timestamp: t / 1000,
        level: 'error',
        release: `openkeep@${APP_VERSION}`,
        environment: opts.environment,
        sdk: { name: 'openkeep.envelope', version: APP_VERSION },
        ...event,
      }),
    ].join('\n');

    const job = (async () => {
      try {
        const res = await send(dsn.envelopeUrl, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-sentry-envelope',
            'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=openkeep/${APP_VERSION}`,
          },
          body,
          signal: AbortSignal.timeout(sendTimeoutMs),
        });
        // Drain so the socket is released; the answer itself is not interesting.
        await res.arrayBuffer().catch(() => {});
        if (!res.ok) notice(`the endpoint answered ${res.status}`);
      } catch (err) {
        notice(err instanceof Error ? scrubText(err.message, 200) : 'request failed');
      }
    })();
    pending.add(job);
    void job.finally(() => pending.delete(job));
  };

  const build = (
    type: string,
    value: string,
    stack: string,
    tags: Record<string, string>,
    request?: { method?: string | undefined; url?: string | undefined },
  ) => {
    const frames = scrubStack(stack);
    return {
      platform: tags.source === 'client' ? 'javascript' : 'node',
      exception: {
        values: [{ type, value, ...(frames.length > 0 ? { stacktrace: { frames } } : {}) }],
      },
      tags,
      // The route template only: no query, no headers, no cookies, no body.
      ...(request?.url ? { request: { method: request.method, url: request.url } } : {}),
    };
  };

  const fingerprintOf = (type: string, value: string, stack: string) =>
    `${type}|${value}|${scrubStack(stack, 3).at(-1)?.filename ?? ''}|${scrubStack(stack, 3).at(-1)?.lineno ?? ''}`;

  return {
    enabled: true,
    captureException(err, ctx) {
      try {
        const { type, value, stack } = describe(err);
        const tags: Record<string, string> = { source: ctx.source };
        if (ctx.queue) tags.queue = scrubText(ctx.queue, 80);
        if (ctx.status !== undefined) tags.status = String(ctx.status);
        enqueue(
          build(type, value, stack, tags, {
            method: ctx.method,
            url: ctx.route ? scrubRoute(ctx.route) : undefined,
          }),
          fingerprintOf(type, value, stack),
        );
      } catch {
        // never let reporting break the thing it reports on
      }
    },
    captureClientReport(report) {
      try {
        const type = scrubText(report.name ?? 'Error', 100) || 'Error';
        const value = scrubText(report.message);
        const stack = report.stack ?? '';
        const tags: Record<string, string> = { source: 'client' };
        if (report.kind) tags.kind = scrubText(report.kind, 40);
        enqueue(
          build(type, value, stack, tags, {
            url: report.route ? scrubRoute(report.route) : undefined,
          }),
          `client|${fingerprintOf(type, value, stack)}`,
        );
      } catch {
        // see above
      }
    },
    async flush(timeoutMs = 2000) {
      if (pending.size === 0) return;
      await Promise.race([
        Promise.allSettled([...pending]),
        new Promise((resolve) => setTimeout(resolve, timeoutMs).unref()),
      ]);
    },
  };
}

interface CrashProcess {
  on(
    event: 'uncaughtException' | 'unhandledRejection',
    listener: (reason: unknown) => void,
  ): unknown;
}

/**
 * Reports a crash before the process dies. Node's default for an uncaught
 * exception or a rejection nobody handled is to exit with status 1; a listener
 * replaces that default, so it is put back by hand: the report gets a short
 * window to leave, then the process ends exactly as it would have. Nothing is
 * installed for a reporter that is off, so the default behaviour is untouched.
 */
export function installCrashReporting(
  reporter: ErrorReporter,
  log: { fatal: (obj: object, msg: string) => void },
  proc: CrashProcess = process,
  exit: (code: number) => void = (code) => process.exit(code),
  flushMs = 2000,
): void {
  if (!reporter.enabled) return;
  const crash = (origin: string) => (err: unknown) => {
    try {
      log.fatal({ err }, origin);
    } finally {
      reporter.captureException(err, { source: 'process' });
      void reporter.flush(flushMs).finally(() => exit(1));
    }
  };
  proc.on('uncaughtException', crash('uncaught exception'));
  proc.on('unhandledRejection', crash('unhandled rejection'));
}
