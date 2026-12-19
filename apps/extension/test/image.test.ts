import { LIMITS } from '@openkeep/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchImageDirect,
  IMAGE_MAX_BYTES,
  ImageUnavailable,
  imageName,
  loadImage,
  sniffImage,
} from '../src/lib/image';
import { installChrome } from './chrome';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP = Uint8Array.from(
  [...'RIFF']
    .map((c) => c.charCodeAt(0))
    .concat(
      [0, 0, 0, 0],
      [...'WEBP'].map((c) => c.charCodeAt(0)),
    ),
);
const GIF = Uint8Array.from([...'GIF89a'].map((c) => c.charCodeAt(0)));

function bytesResponse(bytes: Uint8Array, init?: ResponseInit): Response {
  return new Response(bytes as BodyInit, init);
}

describe('limits', () => {
  it('matches the server’s image ceiling', () => {
    expect(IMAGE_MAX_BYTES).toBe(LIMITS.imageMaxBytes);
  });
});

describe('sniffImage', () => {
  it('reads the type from the bytes, not from what a server says', () => {
    expect(sniffImage(PNG)).toBe('image/png');
    expect(sniffImage(JPEG)).toBe('image/jpeg');
    expect(sniffImage(WEBP)).toBe('image/webp');
    expect(sniffImage(GIF)).toBe('image/gif');
    expect(sniffImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(
      null,
    );
    expect(sniffImage(new Uint8Array())).toBe(null);
  });
});

describe('imageName', () => {
  it('uses the address’s last segment with an extension that matches the bytes', () => {
    expect(imageName('https://e.com/a/Sunset%20photo.jpeg?x=1', 'image/png')).toBe(
      'Sunset-photo.png',
    );
    expect(imageName('https://e.com/', 'image/webp')).toBe('image.webp');
    expect(imageName('data:image/png;base64,AAAA', 'image/png')).toBe('image.png');
    expect(imageName('https://e.com/%00../..', 'image/gif')).toBe('image.gif');
  });
});

describe('fetchImageDirect', () => {
  it('downloads without cookies and checks the bytes', async () => {
    const doFetch = vi.fn(async () => bytesResponse(PNG));
    const image = await fetchImageDirect('https://cdn.e.com/p.png', doFetch as typeof fetch);
    expect(image).toMatchObject({ mime: 'image/png', name: 'p.png' });
    expect(image.bytes).toEqual(PNG);
    expect(doFetch).toHaveBeenCalledWith(
      'https://cdn.e.com/p.png',
      expect.objectContaining({ credentials: 'omit' }),
    );
  });

  it('refuses a file that is not a supported image, whatever it claims to be', async () => {
    const doFetch = vi.fn(
      async () => new Response('<svg/>', { headers: { 'content-type': 'image/png' } }),
    );
    await expect(
      fetchImageDirect('https://cdn.e.com/p.png', doFetch as typeof fetch),
    ).rejects.toMatchObject({ kind: 'unsupported' });
  });

  it('refuses an image over the ceiling, by declared size and by actual size', async () => {
    const declared = vi.fn(async () =>
      bytesResponse(PNG, { headers: { 'content-length': String(IMAGE_MAX_BYTES + 1) } }),
    );
    await expect(
      fetchImageDirect('https://cdn.e.com/p.png', declared as typeof fetch),
    ).rejects.toMatchObject({ kind: 'too_large' });
    const big = new Uint8Array(IMAGE_MAX_BYTES + 1);
    big.set(PNG);
    const actual = vi.fn(async () => bytesResponse(big));
    await expect(
      fetchImageDirect('https://cdn.e.com/p.png', actual as typeof fetch),
    ).rejects.toMatchObject({ kind: 'too_large' });
  });

  it('calls a blocked or failed download unreachable, and never fetches blob: addresses', async () => {
    const blocked = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(
      fetchImageDirect('https://cdn.e.com/p.png', blocked as typeof fetch),
    ).rejects.toMatchObject({ kind: 'unreachable' });
    const missing = vi.fn(async () => new Response('no', { status: 404 }));
    await expect(
      fetchImageDirect('https://cdn.e.com/p.png', missing as typeof fetch),
    ).rejects.toMatchObject({ kind: 'unreachable' });
    const never = vi.fn();
    await expect(
      fetchImageDirect('blob:https://e.com/1234', never as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(ImageUnavailable);
    expect(never).not.toHaveBeenCalled();
  });
});

describe('loadImage', () => {
  let env: ReturnType<typeof installChrome>;
  beforeEach(() => {
    env = installChrome();
  });
  const blocked = vi.fn(async () => {
    throw new TypeError('Failed to fetch');
  }) as unknown as typeof fetch;

  it('falls back to reading the image inside the page when the extension is blocked', async () => {
    env.chrome.scripting.executeScript.mockResolvedValueOnce([
      { frameId: 4, result: { ok: true, base64: btoa(String.fromCharCode(...PNG)) } },
    ]);
    const image = await loadImage({ url: 'blob:https://e.com/1', tabId: 7, frameId: 4 }, blocked);
    expect(image.bytes).toEqual(PNG);
    expect(image.mime).toBe('image/png');
    expect(env.chrome.scripting.executeScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 7, frameIds: [4] },
        args: ['blob:https://e.com/1', IMAGE_MAX_BYTES],
      }),
    );
  });

  it('does not ask the page after a definite refusal', async () => {
    const svg = vi.fn(async () => new Response('<svg/>')) as unknown as typeof fetch;
    await expect(loadImage({ url: 'https://e.com/a.svg', tabId: 7 }, svg)).rejects.toMatchObject({
      kind: 'unsupported',
    });
    expect(env.chrome.scripting.executeScript).not.toHaveBeenCalled();
  });

  it('gives up with a reason when the page cannot read it either', async () => {
    env.chrome.scripting.executeScript.mockResolvedValueOnce([
      { frameId: 0, result: { ok: false, kind: 'unreachable', reason: '' } },
    ]);
    await expect(
      loadImage({ url: 'https://e.com/a.png', tabId: 7 }, blocked),
    ).rejects.toMatchObject({ kind: 'unreachable' });
    env.chrome.scripting.executeScript.mockRejectedValueOnce(new Error('Cannot access this page'));
    await expect(
      loadImage({ url: 'https://e.com/a.png', tabId: 7 }, blocked),
    ).rejects.toMatchObject({ kind: 'unreachable' });
    // Without a tab there is nowhere else to look.
    await expect(loadImage({ url: 'https://e.com/a.png' }, blocked)).rejects.toMatchObject({
      kind: 'unreachable',
    });
  });
});
