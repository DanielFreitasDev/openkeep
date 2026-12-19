import { AppError } from '../../lib/errors.js';

/** Google's hosts this server talks to, directly or through Better Auth. */
const GOOGLE_HOSTS = new Set([
  'accounts.google.com',
  'oauth2.googleapis.com',
  'www.googleapis.com',
  'tasks.googleapis.com',
]);

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
export const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
export const TASKS_API_URL = 'https://tasks.googleapis.com/tasks/v1';

/** One Google call may not hold a request (or a job) longer than this. */
const GOOGLE_TIMEOUT_MS = 20_000;

let testOrigin: string | null = null;
let installed = false;

/**
 * The GOOGLE_TEST_ORIGIN seam. Better Auth's Google provider has Google's URLs
 * built in (the code exchange in its OAuth callback), so the only place a test
 * can swap Google for a fake is `fetch` itself: requests to Google's hosts go
 * to the fake's origin, same path and query; everything else is untouched.
 * `loadConfig` refuses the variable in production, so a real deploy never
 * reaches this.
 */
export function routeGoogleTo(origin: string): void {
  testOrigin = origin;
  if (installed) return;
  installed = true;
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const raw = input instanceof Request ? input.url : String(input);
    const url = URL.canParse(raw) ? new URL(raw) : null;
    if (testOrigin && url?.protocol === 'https:' && GOOGLE_HOSTS.has(url.hostname)) {
      const target = `${testOrigin}${url.pathname}${url.search}`;
      return input instanceof Request
        ? realFetch(new Request(target, input), init)
        : realFetch(target, init);
    }
    return realFetch(input, init);
  }) as typeof fetch;
}

/**
 * A Google call failed in a way a retry might fix — the network, a 5xx, the
 * quota — and the person should hear "try again", not "reconnect".
 */
export function googleUnavailable(detail: string): AppError {
  return new AppError(502, 'google_unavailable', 'Google is unavailable', detail);
}

/**
 * OpenKeep holds no usable grant for what was asked: never connected, the
 * scope was not granted, or Google revoked it. The client answers this by
 * starting Google's consent screen, then retrying.
 */
export function googleNotConnected(detail: string): AppError {
  return new AppError(409, 'google_not_connected', 'Google account not connected', detail);
}

/** `fetch` with a deadline: a hung Google must not hang a request or a worker. */
export async function googleFetch(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS) });
  } catch {
    // Network errors and timeouts carry the URL at most; nothing secret to keep.
    throw googleUnavailable('Google could not be reached');
  }
}

/** The `reason` of Google's error envelope (`error.errors[0].reason`, or the status). */
export async function googleErrorReason(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as {
      error?: { status?: string; errors?: { reason?: string }[] } | string;
    };
    if (typeof body.error === 'string') return body.error;
    return body.error?.errors?.[0]?.reason ?? body.error?.status ?? '';
  } catch {
    return '';
  }
}

/**
 * Maps a failed Drive or Tasks response to what the person can do about it.
 * 401 is handled by the caller (one refresh and retry) before this is reached.
 */
export async function toGoogleError(res: Response, what: string): Promise<AppError> {
  const reason = await googleErrorReason(res);
  // A missing scope is the person's to fix (grant it again); an API the
  // operator never enabled (`accessNotConfigured`) is not, so it stays an
  // error instead of sending them round the consent screen for nothing.
  if (res.status === 401 || /insufficientPermissions|SCOPE_INSUFFICIENT/i.test(reason)) {
    return googleNotConnected(`Google refused access to ${what}`);
  }
  if (res.status === 429 || /rateLimit|quota/i.test(reason)) {
    return googleUnavailable(`Google's quota for ${what} is used up for now`);
  }
  return googleUnavailable(`Google answered ${res.status} for ${what}`);
}
