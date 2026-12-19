/**
 * Getting the bytes of an image the person right-clicked, so they can be
 * uploaded to the note as an attachment.
 *
 * Two attempts, in this order, and neither needs a host permission of its own:
 *  1. the extension fetches the address itself (works for `data:` URLs, for
 *     servers that allow cross-origin reads, and, thanks to `activeTab`, for
 *     the page's own origin);
 *  2. a tiny function injected into the frame that shows the image fetches it
 *     with the page's own access (works for `blob:` URLs and images behind the
 *     page's cookies).
 * When both fail the caller still saves the note, with the image's address as
 * a link, and says so.
 */

/** Mirrors `LIMITS.imageMaxBytes` in @openkeep/shared; a unit test keeps them in step. */
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;

export interface ImageBytes {
  bytes: Uint8Array;
  mime: string;
  name: string;
}

export type ImageFailure = 'too_large' | 'unsupported' | 'unreachable';

/** Why the image itself could not be saved, in words fit for the page notice. */
export class ImageUnavailable extends Error {
  readonly kind: ImageFailure;
  constructor(kind: ImageFailure, message: string) {
    super(message);
    this.name = 'ImageUnavailable';
    this.kind = kind;
  }
}

const TOO_LARGE = `it is larger than ${IMAGE_MAX_BYTES / 1024 / 1024} MB`;
const UNSUPPORTED = 'only JPEG, PNG, GIF and WebP images can be attached';
const UNREACHABLE = 'the website does not let the extension read it';

const EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

/** The type the bytes really are (never the server's say-so), or null. */
export function sniffImage(bytes: Uint8Array): string | null {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  if (
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => at(i) === b) // PNG
  ) {
    return 'image/png';
  }
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38) return 'image/gif';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** A file name for the attachment: the address's last segment, else `image.<ext>`. */
export function imageName(url: string, mime: string): string {
  const ext = EXTENSION[mime] ?? 'img';
  let base = '';
  try {
    const parsed = new URL(url);
    // A data: or blob: address has no file name in it.
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      base = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '');
    }
  } catch {
    // data: and malformed addresses fall through to the default
  }
  base = base
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80);
  return `${base || 'image'}.${ext}`;
}

function checked(bytes: Uint8Array, url: string): ImageBytes {
  if (bytes.length > IMAGE_MAX_BYTES) throw new ImageUnavailable('too_large', TOO_LARGE);
  const mime = sniffImage(bytes);
  if (!mime) throw new ImageUnavailable('unsupported', UNSUPPORTED);
  return { bytes, mime, name: imageName(url, mime) };
}

/** Reads a body up to the ceiling; refuses early when the size is declared. */
async function readCapped(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > IMAGE_MAX_BYTES) {
    throw new ImageUnavailable('too_large', TOO_LARGE);
  }
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > IMAGE_MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new ImageUnavailable('too_large', TOO_LARGE);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Attempt 1: the extension fetches the address itself. */
export async function fetchImageDirect(
  url: string,
  doFetch: typeof fetch = (input, init) => fetch(input, init),
): Promise<ImageBytes> {
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    throw new ImageUnavailable('unreachable', 'the image address is not valid');
  }
  // `blob:` URLs belong to the page that made them; only the page can read them.
  if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'data:') {
    throw new ImageUnavailable('unreachable', UNREACHABLE);
  }
  try {
    const res = await doFetch(url, {
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new ImageUnavailable('unreachable', UNREACHABLE);
    return checked(await readCapped(res), url);
  } catch (err) {
    if (err instanceof ImageUnavailable) throw err;
    throw new ImageUnavailable('unreachable', UNREACHABLE);
  }
}

export type InPageResult =
  | { ok: true; base64: string }
  | { ok: false; kind: ImageFailure; reason: string };

/**
 * Attempt 2. Runs inside the page (injected with `chrome.scripting`), so it
 * must not reference anything outside its own body. Returns base64 because a
 * script result has to survive JSON.
 */
export async function fetchImageInPage(url: string, max: number): Promise<InPageResult> {
  try {
    const res = await fetch(url, { cache: 'force-cache' });
    if (!res.ok) return { ok: false, kind: 'unreachable', reason: '' };
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > max) {
      return { ok: false, kind: 'too_large', reason: '' };
    }
    const buffer = new Uint8Array(await res.arrayBuffer());
    if (buffer.length > max) return { ok: false, kind: 'too_large', reason: '' };
    let binary = '';
    for (let i = 0; i < buffer.length; i += 0x8000) {
      binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000));
    }
    return { ok: true, base64: btoa(binary) };
  } catch {
    return { ok: false, kind: 'unreachable', reason: '' };
  }
}

export interface ImageSource {
  url: string;
  tabId?: number;
  frameId?: number;
}

const MESSAGES: Record<ImageFailure, string> = {
  too_large: TOO_LARGE,
  unsupported: UNSUPPORTED,
  unreachable: UNREACHABLE,
};

/** Gets the image's bytes, or throws an `ImageUnavailable` saying why not. */
export async function loadImage(source: ImageSource, doFetch?: typeof fetch): Promise<ImageBytes> {
  let direct: ImageUnavailable;
  try {
    return await fetchImageDirect(source.url, doFetch);
  } catch (err) {
    if (!(err instanceof ImageUnavailable)) throw err;
    // A definite "no" (too big, wrong type) will not change in the page.
    if (err.kind !== 'unreachable' || source.tabId === undefined) throw err;
    direct = err;
  }
  try {
    const results = await chrome.scripting.executeScript({
      target: {
        tabId: source.tabId,
        ...(source.frameId === undefined ? {} : { frameIds: [source.frameId] }),
      },
      func: fetchImageInPage,
      args: [source.url, IMAGE_MAX_BYTES],
    });
    const result = results[0]?.result;
    if (!result) throw direct;
    if (!result.ok) throw new ImageUnavailable(result.kind, MESSAGES[result.kind]);
    const binary = atob(result.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return checked(bytes, source.url);
  } catch (err) {
    throw err instanceof ImageUnavailable ? err : direct;
  }
}
