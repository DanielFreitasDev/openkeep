import type { InstanceMeta, UserSettings } from '@openkeep/shared';
import { scrubRoute, scrubText } from '@openkeep/shared';
import type { QueryClient } from '@tanstack/react-query';
import { currentAppHref } from './keep-history.js';

/**
 * The browser's half of optional error reporting (DECISIONS #65).
 *
 * Nothing runs until an error happens. Then, and only then, it asks the
 * instance whether an operator turned reporting on (`/api/meta`), whether
 * this account has OpenKeep extras on and whether it opted out (`errorReports`); with no endpoint configured the
 * answer is "no" and no report is ever sent. A report is the error's class,
 * its message and its stack, scrubbed here and again by the server, plus the
 * route's shape (`/label/:id`) — never the address, a note, or a cookie. It
 * goes to the app's own server (same origin, no CORS), which forwards it.
 *
 * Nothing in here may throw or wait on anything: a broken reporter must not
 * be the thing that breaks the page.
 */

const MAX_REPORTS_PER_PAGE = 5;
/** Errors the browser raises about things the app cannot do anything about. */
const IGNORED = [/^Script error\.?$/i, /ResizeObserver loop/i, /Non-Error promise rejection/i];

export interface ReportDeps {
  /** Resolves to what the instance and the account allow. */
  allowed: () => Promise<boolean>;
  send: (report: Record<string, string>) => Promise<unknown>;
  route: () => string;
}

export type ReportKind = 'error' | 'unhandledrejection' | 'react';

/** The pure core: scrub, dedupe, cap, ask permission, send — and swallow every failure. */
export function createClientReporter(deps: ReportDeps) {
  const seen = new Set<string>();
  let sent = 0;

  return async function report(error: unknown, kind: ReportKind): Promise<boolean> {
    try {
      const err = error instanceof Error ? error : undefined;
      const message = scrubText(err ? err.message : String(error), 1000);
      if (message === '' || IGNORED.some((re) => re.test(message))) return false;
      const stack = err?.stack ? scrubText(err.stack, 15_000) : undefined;
      const fingerprint = `${err?.name ?? ''}|${message}|${stack?.split('\n')[1] ?? ''}`;
      if (seen.has(fingerprint) || sent >= MAX_REPORTS_PER_PAGE) return false;
      seen.add(fingerprint);

      if (!(await deps.allowed())) return false;
      sent++;
      await deps.send({
        message,
        kind,
        name: scrubText(err?.name ?? 'Error', 100),
        route: scrubRoute(deps.route()),
        ...(stack ? { stack } : {}),
      });
      return true;
    } catch {
      return false;
    }
  };
}

/** The wiring to the real page: the query cache, `fetch`, and `location`. */
export function createPageReporter(queryClient: QueryClient) {
  let meta: Promise<boolean> | undefined;
  return createClientReporter({
    // The router's path (`/label/…`), not the bar's: Keep's addresses keep the
    // view in the fragment, so the bar's path is `/` almost everywhere.
    route: () => currentAppHref().split(/[?#]/, 1)[0] ?? '/',
    allowed: async () => {
      meta ??= (async () => {
        const cached = queryClient.getQueryData<InstanceMeta>(['meta']);
        if (cached) return cached.errorReporting;
        const res = await fetch('/api/meta', { credentials: 'same-origin' });
        return res.ok ? ((await res.json()) as InstanceMeta).errorReporting === true : false;
      })();
      if (!(await meta)) return false;
      // Reports are an OpenKeep extra: an account with extras off sends none
      // (it cannot see the opt-out either), nor one that opted out. Unknown
      // settings (signed out, not loaded yet) leave reporting allowed; the
      // server checks both again against the session.
      const settings = queryClient.getQueryData<UserSettings>(['settings']);
      return settings?.openkeepExtras !== false && settings?.errorReports !== false;
    },
    send: (body) =>
      fetch('/api/client-errors', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'same-origin',
        keepalive: true,
      }),
  });
}

export type PageReporter = ReturnType<typeof createPageReporter>;

/** Listens for what the page itself does not catch; returns the reporter for React/router errors. */
export function installErrorReporting(queryClient: QueryClient): PageReporter {
  const report = createPageReporter(queryClient);
  window.addEventListener('error', (event) => {
    void report(event.error ?? event.message, 'error');
  });
  window.addEventListener('unhandledrejection', (event) => {
    void report(event.reason, 'unhandledrejection');
  });
  return report;
}
