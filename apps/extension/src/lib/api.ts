import { ClipError, errorFromFetchFailure, errorFromResponse } from './errors';
import { apiUrl } from './url';

/**
 * A client for the handful of OpenKeep endpoints the extension uses. It only
 * ever builds URLs under one origin, sends the token as a Bearer header and
 * never sends cookies, so a browser session on the same site is never mixed in.
 */

export interface Label {
  id: string;
  name: string;
  parentId: string | null;
  position: string;
}

export interface CreatedNote {
  id: string;
  title: string;
}

export interface ClientOptions {
  origin: string;
  token: string;
  /** Injectable for tests; defaults to the global `fetch`. */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 15_000;
/** An image can be 10 MB on a slow link: the upload gets more room than a JSON call. */
export const UPLOAD_TIMEOUT_MS = 60_000;

export interface Client {
  /** Proves the address is an OpenKeep instance and the token is accepted. */
  verify(): Promise<void>;
  listLabels(): Promise<Label[]>;
  createNote(note: { title: string; bodyHtml: string }): Promise<CreatedNote>;
  attachLabel(noteId: string, labelId: string): Promise<void>;
  /** Attaches an image (JPEG, PNG, GIF or WebP; the server checks the bytes) to a note. */
  uploadImage(
    noteId: string,
    image: { bytes: Uint8Array; mime: string; name: string },
  ): Promise<void>;
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isLabel(value: unknown): value is Label {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string' && typeof v.name === 'string' && 'parentId' in v;
}

export function createClient(options: ClientOptions): Client {
  const { origin, token } = options;
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const host = new URL(origin).host;

  async function request(
    method: string,
    path: string,
    {
      body,
      form,
      authenticated = true,
      timeout = timeoutMs,
    }: { body?: unknown; form?: FormData; authenticated?: boolean; timeout?: number } = {},
  ): Promise<{ res: Response; json: unknown }> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (authenticated) headers.authorization = `Bearer ${token}`;
    // A form sets its own content type (with the multipart boundary).
    if (body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await doFetch(apiUrl(origin, path), {
        method,
        headers,
        body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
        // Never the browser's cookies: the token is the only credential.
        credentials: 'omit',
        // A redirect would send the token somewhere the user did not choose.
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeout),
      });
    } catch (err) {
      throw errorFromFetchFailure(err, host);
    }
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
      throw new ClipError(
        'redirect',
        `${host} redirects somewhere else, and the extension will not follow it with your token. Enter the final address (for example https:// instead of http://, or without a "www.").`,
        res.status,
      );
    }
    let json: unknown;
    try {
      json = await readJson(res);
    } catch (err) {
      throw errorFromFetchFailure(err, host);
    }
    if (!res.ok) throw errorFromResponse(res.status, json);
    return { res, json };
  }

  async function listLabels(): Promise<Label[]> {
    const { json } = await request('GET', '/api/labels');
    if (!Array.isArray(json)) {
      throw new ClipError('not_openkeep', `${host} did not answer like an OpenKeep instance.`);
    }
    return json.filter(isLabel);
  }

  return {
    listLabels,

    async verify() {
      // Public and cheap: tells an OpenKeep instance from any other website.
      // A site that answers every path with its home page (an SPA fallback)
      // gets 200 + HTML here, so the body is what decides.
      const meta = await request('GET', '/api/meta', { authenticated: false });
      const m = meta.json as Record<string, unknown> | undefined;
      if (typeof m !== 'object' || m === null || typeof m.signupEnabled !== 'boolean') {
        throw new ClipError(
          'not_openkeep',
          `${host} answered, but it does not look like an OpenKeep instance. Check the address.`,
        );
      }
      // Authenticated and cheap: the label list the popup needs anyway.
      await listLabels();
    },

    async createNote(note) {
      const { json } = await request('POST', '/api/notes', {
        body: { type: 'text', title: note.title, bodyHtml: note.bodyHtml },
      });
      const created = json as Record<string, unknown> | undefined;
      if (typeof created?.id !== 'string') {
        throw new ClipError('unexpected', 'The instance saved the note but did not say which one.');
      }
      return { id: created.id, title: typeof created.title === 'string' ? created.title : '' };
    },

    async uploadImage(noteId, image) {
      const form = new FormData();
      // Copy into a fresh buffer: a view over a shared one is not a valid Blob part.
      form.append('file', new Blob([image.bytes.slice().buffer], { type: image.mime }), image.name);
      try {
        await request('POST', `/api/notes/${encodeURIComponent(noteId)}/attachments`, {
          form,
          timeout: UPLOAD_TIMEOUT_MS,
        });
      } catch (err) {
        // A 404 here is the note, not the instance (the API itself answered).
        if (err instanceof ClipError && err.status === 404) {
          throw new ClipError('invalid_note', 'The note no longer exists.', 404);
        }
        throw err;
      }
    },

    async attachLabel(noteId, labelId) {
      try {
        await request(
          'PUT',
          `/api/notes/${encodeURIComponent(noteId)}/labels/${encodeURIComponent(labelId)}`,
        );
      } catch (err) {
        if (err instanceof ClipError && err.status === 404) {
          throw new ClipError('invalid_note', 'The label no longer exists.', 404);
        }
        throw err;
      }
    },
  };
}
