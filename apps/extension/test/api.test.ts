import { describe, expect, it, vi } from 'vitest';
import { createClient } from '../src/lib/api';
import { ClipError } from '../src/lib/errors';

const ORIGIN = 'https://keep.example.com';
const TOKEN = `okp_${'a'.repeat(43)}`;
const META = {
  oauth: { google: false, github: false },
  passwordReset: false,
  trashRetentionDays: 7,
  signupEnabled: true,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function client(fetchImpl: typeof fetch, timeoutMs?: number) {
  return createClient({ origin: ORIGIN, token: TOKEN, fetch: fetchImpl, timeoutMs });
}

async function rejection(promise: Promise<unknown>): Promise<ClipError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(ClipError);
    return err as ClipError;
  }
  throw new Error('expected a rejection');
}

describe('requests', () => {
  it('only ever contacts the configured origin, with the token and no cookies', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      json({ id: 'n1', title: 'T' }, 201),
    );
    const c = client(fetchMock as unknown as typeof fetch);
    await c.createNote({ title: 'T', bodyHtml: '<p>x</p>' });
    await c.attachLabel('n1', 'l1');

    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      `${ORIGIN}/api/notes`,
      `${ORIGIN}/api/notes/n1/labels/l1`,
    ]);
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      redirect: 'manual',
      cache: 'no-store',
    });
    expect((init?.headers as Record<string, string> | undefined)?.authorization).toBe(
      `Bearer ${TOKEN}`,
    );
    expect(JSON.parse(init?.body as string)).toEqual({
      type: 'text',
      title: 'T',
      bodyHtml: '<p>x</p>',
    });
  });

  it('uploads an image as multipart under the same rules, with no JSON content type', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      json({ id: 'a1' }, 201),
    );
    await client(fetchMock as unknown as typeof fetch).uploadImage('n1', {
      bytes: new Uint8Array([0x89, 0x50]),
      mime: 'image/png',
      name: 'pic.png',
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(`${ORIGIN}/api/notes/n1/attachments`);
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'manual' });
    const headers = init?.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${TOKEN}`);
    // fetch must set the multipart boundary itself.
    expect(headers['content-type']).toBeUndefined();
    const form = init?.body;
    expect(form).toBeInstanceOf(FormData);
    const file = (form as FormData).get('file') as File;
    expect(file.name).toBe('pic.png');
    expect(file.type).toBe('image/png');
    expect(file.size).toBe(2);
  });

  it('explains a refused upload', async () => {
    const full = vi.fn(async () =>
      json({ code: 'storage_quota_exceeded', detail: 'Storage is full' }, 413),
    );
    const err = await rejection(
      client(full as unknown as typeof fetch).uploadImage('n1', {
        bytes: new Uint8Array(1),
        mime: 'image/png',
        name: 'a.png',
      }),
    );
    expect(err.code).toBe('quota');
    const gone = vi.fn(async () => json({}, 404));
    expect(
      (
        await rejection(
          client(gone as unknown as typeof fetch).uploadImage('n1', {
            bytes: new Uint8Array(1),
            mime: 'image/png',
            name: 'a.png',
          }),
        )
      ).code,
    ).toBe('invalid_note');
  });

  it('encodes ids placed in the path', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request) => json({}));
    await client(fetchMock as unknown as typeof fetch).attachLabel('a/b', '../c');
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${ORIGIN}/api/notes/a%2Fb/labels/..%2Fc`);
  });
});

describe('verify', () => {
  it('succeeds when /api/meta is OpenKeep and the token reads labels', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith('/api/meta') ? json(META) : json([]),
    );
    await expect(client(fetchMock as unknown as typeof fetch).verify()).resolves.toBeUndefined();
    // The public probe is sent without the token.
    const first = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((first[1].headers as Record<string, string>).authorization).toBeUndefined();
  });

  it('refuses a site that answers every path with a page (not OpenKeep)', async () => {
    const html = async () => new Response('<!doctype html><title>Home</title>', { status: 200 });
    const err = await rejection(client(html as unknown as typeof fetch).verify());
    expect(err.code).toBe('not_openkeep');
  });

  it('refuses JSON that is not OpenKeep’s', async () => {
    const other = async () => json({ hello: 'world' });
    expect((await rejection(client(other as unknown as typeof fetch).verify())).code).toBe(
      'not_openkeep',
    );
  });

  it('reports a revoked or wrong token', async () => {
    const fetchMock = async (url: string | URL | Request) =>
      String(url).endsWith('/api/meta')
        ? json(META)
        : json(
            { title: 'Unauthorized', detail: 'Invalid or expired API token', code: 'unauthorized' },
            401,
          );
    const err = await rejection(client(fetchMock as unknown as typeof fetch).verify());
    expect(err.code).toBe('unauthorized');
  });

  it('reports an address that is not there', async () => {
    const down = async () => {
      throw new TypeError('Failed to fetch');
    };
    const err = await rejection(client(down as unknown as typeof fetch).verify());
    expect(err.code).toBe('network');
    expect(err.message).toContain('keep.example.com');
  });

  it('reports a 404 API as not OpenKeep', async () => {
    const notFound = async () => json({ title: 'Not Found' }, 404);
    expect((await rejection(client(notFound as unknown as typeof fetch).verify())).code).toBe(
      'not_openkeep',
    );
  });

  it('refuses to follow a redirect with the token', async () => {
    const redirect = async () =>
      new Response(null, { status: 301, headers: { location: 'https://x.test/' } });
    const err = await rejection(client(redirect as unknown as typeof fetch).listLabels());
    expect(err.code).toBe('redirect');
  });

  it('reports an opaque redirect (what a browser returns for redirect: manual)', async () => {
    const opaque = async () =>
      ({ type: 'opaqueredirect', status: 0, ok: false }) as unknown as Response;
    const err = await rejection(client(opaque as unknown as typeof fetch).listLabels());
    expect(err.code).toBe('redirect');
  });

  it('gives up on an instance that never answers', async () => {
    const hang = (_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    const err = await rejection(client(hang as unknown as typeof fetch, 20).listLabels());
    expect(err.code).toBe('timeout');
  });
});

describe('labels and notes', () => {
  it('keeps only well-formed labels', async () => {
    const fetchMock = async () =>
      json([
        { id: 'l1', name: 'Work', parentId: null, position: 'a0' },
        { id: 'l2', name: 'Ideas', parentId: 'l1', position: 'a0' },
        { nope: true },
        'junk',
      ]);
    const labels = await client(fetchMock as unknown as typeof fetch).listLabels();
    expect(labels.map((l) => l.id)).toEqual(['l1', 'l2']);
  });

  it('rejects a label list that is not a list', async () => {
    const fetchMock = async () => json({ labels: [] });
    expect((await rejection(client(fetchMock as unknown as typeof fetch).listLabels())).code).toBe(
      'not_openkeep',
    );
  });

  it('maps a rejected note to a readable error', async () => {
    const fetchMock = async () =>
      json({ title: 'Bad Request', detail: 'title: too long', code: 'validation_failed' }, 400);
    const err = await rejection(
      client(fetchMock as unknown as typeof fetch).createNote({ title: 'x', bodyHtml: '' }),
    );
    expect(err.code).toBe('invalid_note');
    expect(err.message).toContain('title: too long');
  });

  it('refuses a created note without an id', async () => {
    const fetchMock = async () => json({}, 201);
    const err = await rejection(
      client(fetchMock as unknown as typeof fetch).createNote({ title: 'x', bodyHtml: '' }),
    );
    expect(err.code).toBe('unexpected');
  });

  it('says a deleted label is gone', async () => {
    const fetchMock = async () => json({ title: 'Not Found' }, 404);
    const err = await rejection(client(fetchMock as unknown as typeof fetch).attachLabel('n', 'l'));
    expect(err.message).toBe('The label no longer exists.');
  });
});
