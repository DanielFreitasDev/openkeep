/**
 * Instance address handling. The extension talks to exactly one origin — the
 * one the user typed on the options page and then granted — so everything that
 * builds a URL goes through here.
 */

export type ParsedInstanceUrl = { ok: true; origin: string } | { ok: false; error: string };

/** `http://` is acceptable where the traffic never leaves the user's own network. */
function isLocalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host.startsWith('fe80:') || /^f[cd][0-9a-f]{2}:/.test(host)) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 127 ||
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254)
    );
  }
  // A bare name like `nas` only resolves on the local network.
  return !host.includes('.') && !host.includes(':');
}

const EXAMPLE = 'Example: https://keep.example.com';

/**
 * Turns what the user typed into an origin (`https://keep.example.com`).
 * Refuses what could never work or would put the token at risk: other
 * schemes, credentials in the URL, and plain http to a host on the internet.
 * A trailing slash, query or fragment is dropped; a path is an error because
 * OpenKeep is always served from the root of its origin.
 */
export function parseInstanceUrl(input: string): ParsedInstanceUrl {
  const raw = input.trim();
  if (raw === '') return { ok: false, error: 'Enter the address of your OpenKeep instance.' };

  // Forgiving about the scheme: `keep.example.com` means https.
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { ok: false, error: `That is not a valid address. ${EXAMPLE}` };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return {
      ok: false,
      error: 'The address must start with https:// (or http:// on your own network).',
    };
  }
  if (url.username !== '' || url.password !== '') {
    return {
      ok: false,
      error: 'Remove the username and password from the address; the token has its own field.',
    };
  }
  if (url.hostname === '') return { ok: false, error: `That is not a valid address. ${EXAMPLE}` };
  if (url.protocol === 'http:' && !isLocalHost(url.hostname)) {
    return {
      ok: false,
      error:
        'Use https:// — over plain http the token would travel unencrypted. (http:// is only accepted for localhost and private network addresses.)',
    };
  }
  if (url.pathname !== '/' && url.pathname !== '') {
    return {
      ok: false,
      error:
        'Enter only the address of the instance, without a path. OpenKeep is served from the root of its address.',
    };
  }
  return { ok: true, origin: url.origin };
}

/** The match pattern the browser needs to grant for requests to that origin. */
export function originPattern(origin: string): string {
  return `${origin}/*`;
}

export function apiUrl(origin: string, path: string): string {
  return `${origin}${path}`;
}

/** Where the instance opens a note in its editor (`/?note=<id>`). */
export function noteUrl(origin: string, noteId: string): string {
  return `${origin}/?note=${encodeURIComponent(noteId)}`;
}

/** A personal access token is `okp_` plus 43 base64url characters. */
export function looksLikeToken(token: string): boolean {
  return /^okp_[A-Za-z0-9_-]{20,}$/.test(token);
}
