/**
 * Scrubbing for error reports.
 *
 * An error report must say *what broke and where* and nothing about *whose
 * data was involved*. Messages are free text written by libraries (a database
 * driver quotes the row it choked on, a parser quotes the input), so the
 * defence is not "trust the message": it is to reduce every string to a shape
 * that cannot carry a note's words, an address or a credential, on the client
 * before it leaves the browser and again on the server before it leaves the
 * instance. Both sides use this one module so they cannot drift.
 */

const EMAIL_RE = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const JWT_RE = /\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}\b/g;
const BEARER_RE = /\b(Bearer|Basic)\s+[\w.~+/=-]+/gi;
/** `okp_…` personal access tokens and `oka_…`-style prefixed secrets. */
const PREFIXED_SECRET_RE = /\bok[a-z]_[\w-]{6,}/gi;
/** `cookie: …`, `password=…`, `token: …`: the value after a sensitive name. */
const SENSITIVE_PAIR_RE =
  /\b(cookie|set-cookie|authorization|password|passwd|secret|token|api[_-]?key|session|csrf)\b(["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&)}\]]+)/gi;
/** `?key=value&…`: a query string can carry anything (share tokens, search words). */
const QUERY_RE = /\?[\w%.~+-]+=[^\s"'<>)]*/g;
const LONG_TOKEN_RE = /[A-Za-z0-9_-]{32,}/g;
/** 20+ characters of the token alphabet that include a digit: ids, hashes, keys. */
const DIGIT_TOKEN_RE = /\b(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{20,}\b/g;

/**
 * A quoted stretch of prose. Libraries quote the value they choked on ("could
 * not parse \"my shopping list\""), and prose is the one thing no pattern can
 * recognise, so a quote holding a space, or a lot of text, is emptied. A short
 * single word stays: `reading 'map'` is how a TypeError names the property.
 * The opening quote must follow a space or punctuation, so an apostrophe in
 * "user's" is not one.
 */
const QUOTED_PROSE_RES = [/"([^"\n]*)"/g, /'([^'\n]*)'/g, /`([^`\n]*)`/g];
const QUOTE_OPENS = /[\s([{:=,]/;
const QUOTE_CLOSES = /[\s)\]}:;,.!?]/;

function emptyQuotedProse(input: string): string {
  let out = input;
  for (const re of QUOTED_PROSE_RES) {
    out = out.replace(re, (match, inner: string, offset: number, whole: string) => {
      const before = offset === 0 ? ' ' : (whole[offset - 1] ?? ' ');
      const after = whole[offset + match.length] ?? ' ';
      if (!QUOTE_OPENS.test(before) || !QUOTE_CLOSES.test(after)) return match;
      if (!/\s/.test(inner) && inner.length <= 40) return match;
      const q = match[0] ?? '"';
      return `${q}[text]${q}`;
    });
  }
  return out;
}

/**
 * What an ORM prints on a failed query: the SQL and its parameters, which are
 * the note's content. Only the fact that a query failed survives.
 */
const DRIVER_ECHO_RE = /(Failed query:|\bparams:)[\s\S]*/;

export const SCRUBBED_MAX = 500;

/** One free-text string, reduced to something safe to ship. */
export function scrubText(input: unknown, max = SCRUBBED_MAX): string {
  if (typeof input !== 'string') return '';
  return emptyQuotedProse(input)
    .replace(DRIVER_ECHO_RE, (_m, lead: string) => `${lead.replace(/:$/, '')} [details removed]`)
    .replace(JWT_RE, '[token]')
    .replace(BEARER_RE, '$1 [token]')
    .replace(SENSITIVE_PAIR_RE, '$1$2[redacted]')
    .replace(EMAIL_RE, '[email]')
    .replace(UUID_RE, '[id]')
    .replace(PREFIXED_SECRET_RE, '[token]')
    .replace(QUERY_RE, '?[query]')
    .replace(LONG_TOKEN_RE, '[token]')
    .replace(DIGIT_TOKEN_RE, '[token]')
    .slice(0, max);
}

/**
 * A page address reduced to its route shape: no origin, query or fragment,
 * and every id-like segment (note ids, share tokens, label ids) becomes `:id`.
 */
export function scrubRoute(input: unknown): string {
  if (typeof input !== 'string') return '';
  const path = (input.split(/[?#]/)[0] ?? '').replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '');
  const shaped = path
    .split('/')
    .map((segment) => {
      if (segment === '') return segment;
      const decoded = (() => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      })();
      // Route words are short and plain; anything with a digit, an `@`, a
      // dot-run or length is data (an id, a token, a typed search).
      return /^[A-Za-z][A-Za-z_-]{0,23}$/.test(decoded) ? decoded : ':id';
    })
    .join('/');
  return shaped.slice(0, 200);
}

const FRAME_RE_CHROME = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/;
const FRAME_RE_FIREFOX = /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/;

export interface ScrubbedFrame {
  function?: string;
  filename: string;
  lineno: number;
  colno: number;
  in_app: boolean;
}

/**
 * The part of a file path that identifies the code, not the machine: from the
 * last `src/`, `dist/`, `assets/` or `node_modules/` onward, else the file name.
 * Drops origins, query strings and home directories.
 */
export function scrubFramePath(raw: string): string {
  const path = (raw.split(/[?#]/)[0] ?? '').replace(/^(?:file:\/\/|https?:\/\/[^/]+)/, '');
  const marker = /(?:^|\/)(node_modules|src|dist|assets)\//g;
  let start = -1;
  for (let m = marker.exec(path); m !== null; m = marker.exec(path)) {
    start = m.index + (m[0].startsWith('/') ? 1 : 0);
    if (m[1] === 'node_modules') break;
  }
  const kept = start >= 0 ? path.slice(start) : (path.split('/').pop() ?? path);
  return kept.slice(0, 200);
}

/** A stack trace as structured frames (innermost last, the way Sentry wants them). */
export function scrubStack(stack: unknown, maxFrames = 50): ScrubbedFrame[] {
  if (typeof stack !== 'string') return [];
  const frames: ScrubbedFrame[] = [];
  for (const line of stack.split('\n').slice(0, 400)) {
    const m = FRAME_RE_CHROME.exec(line) ?? FRAME_RE_FIREFOX.exec(line);
    if (!m) continue;
    const filename = scrubFramePath(m[2] ?? '');
    if (filename === '') continue;
    const fn = (m[1] ?? '').trim();
    frames.push({
      ...(fn !== '' ? { function: scrubText(fn, 100) } : {}),
      filename,
      lineno: Number(m[3]),
      colno: Number(m[4]),
      in_app: !filename.startsWith('node_modules/'),
    });
    if (frames.length >= maxFrames) break;
  }
  return frames.reverse();
}
