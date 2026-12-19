// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SHARE_CACHE,
  SHARE_FILENAME_HEADER,
  SHARE_PAYLOAD_URL,
  type SharedPayload,
  sharedToNote,
  shareFileUrl,
  takeSharedPayload,
} from './share-target.js';

/** The slice of the Cache API the module touches, over plain maps. */
class FakeCache {
  entries = new Map<string, Response>();
  async match(url: string) {
    return this.entries.get(url)?.clone();
  }
  put(url: string, res: Response) {
    this.entries.set(url, res);
  }
}

class FakeCacheStorage {
  stores = new Map<string, FakeCache>();
  deleted: string[] = [];
  async open(name: string) {
    let cache = this.stores.get(name);
    if (!cache) {
      cache = new FakeCache();
      this.stores.set(name, cache);
    }
    return cache;
  }
  async delete(name: string) {
    this.deleted.push(name);
    return this.stores.delete(name);
  }
}

const payload = (over: Partial<SharedPayload> = {}): SharedPayload => ({
  title: '',
  text: '',
  url: '',
  fileCount: 0,
  ...over,
});

describe('takeSharedPayload', () => {
  let storage: FakeCacheStorage;

  const stash = async (data: SharedPayload, files: { blob: Blob; name?: string }[] = []) => {
    const cache = await storage.open(SHARE_CACHE);
    cache.put(SHARE_PAYLOAD_URL, new Response(JSON.stringify(data)));
    files.forEach((file, i) => {
      cache.put(
        shareFileUrl(i),
        new Response(file.blob, {
          headers: file.name === undefined ? {} : { [SHARE_FILENAME_HEADER]: file.name },
        }),
      );
    });
  };

  beforeEach(() => {
    storage = new FakeCacheStorage();
    vi.stubGlobal('caches', storage);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns null when the Cache API does not exist', async () => {
    vi.stubGlobal('caches', undefined);
    expect(await takeSharedPayload()).toBeNull();
  });

  it('returns null when nothing was shared, and leaves the cache alone', async () => {
    expect(await takeSharedPayload()).toBeNull();
    expect(storage.deleted).toEqual([]);
  });

  it('reads a share with no file', async () => {
    await stash(payload({ title: 'T', text: 'hello', url: 'https://a.test/' }));
    const taken = await takeSharedPayload();
    expect(taken?.payload).toEqual(payload({ title: 'T', text: 'hello', url: 'https://a.test/' }));
    expect(taken?.files).toEqual([]);
  });

  it('is one-shot: the second read finds nothing', async () => {
    await stash(payload({ text: 'once' }));
    expect(await takeSharedPayload()).not.toBeNull();
    expect(storage.deleted).toEqual([SHARE_CACHE]);
    expect(await takeSharedPayload()).toBeNull();
  });

  it('rebuilds the files with their decoded names and types', async () => {
    await stash(payload({ fileCount: 2 }), [
      {
        blob: new Blob(['png-bytes'], { type: 'image/png' }),
        name: encodeURIComponent('foto é.png'),
      },
      { blob: new Blob(['jpg-bytes'], { type: 'image/jpeg' }), name: 'plain.jpg' },
    ]);
    const taken = await takeSharedPayload();
    expect(taken?.files.map((f) => [f.name, f.type])).toEqual([
      ['foto é.png', 'image/png'],
      ['plain.jpg', 'image/jpeg'],
    ]);
    expect(await taken?.files[0]?.text()).toBe('png-bytes');
  });

  it('falls back to a generated name when the filename is malformed %-encoding', async () => {
    await stash(payload({ fileCount: 1 }), [
      { blob: new Blob(['x'], { type: 'image/webp' }), name: '100%.webp' },
    ]);
    const taken = await takeSharedPayload();
    expect(taken?.files).toHaveLength(1);
    expect(taken?.files[0]?.name).toBe('shared-0');
    expect(taken?.files[0]?.type).toBe('image/webp');
  });

  it('falls back to a generated name when the header is missing', async () => {
    await stash(payload({ fileCount: 1 }), [{ blob: new Blob(['x'], { type: 'image/gif' }) }]);
    expect((await takeSharedPayload())?.files[0]?.name).toBe('shared-0');
  });

  it('skips a file the cache no longer holds, keeping the others', async () => {
    await stash(payload({ fileCount: 2 }), [
      { blob: new Blob(['a'], { type: 'image/png' }), name: 'a.png' },
    ]);
    const taken = await takeSharedPayload();
    expect(taken?.files.map((f) => f.name)).toEqual(['a.png']);
  });
});

describe('sharedToNote', () => {
  it('puts a lone text in the body', () => {
    expect(sharedToNote(payload({ text: ' hello ' }))).toEqual({ title: '', body: 'hello' });
  });

  it('appends the url after the text on its own line', () => {
    expect(sharedToNote(payload({ text: 'read this', url: 'https://a.test/x' }))).toEqual({
      title: '',
      body: 'read this\nhttps://a.test/x',
    });
  });

  it('uses the url alone when there is no text', () => {
    expect(sharedToNote(payload({ url: 'https://a.test/x' })).body).toBe('https://a.test/x');
  });

  it('does not repeat a url that is already inside the text', () => {
    expect(
      sharedToNote(payload({ text: 'Look: https://a.test/x', url: 'https://a.test/x' })).body,
    ).toBe('Look: https://a.test/x');
  });

  it('drops a title that is only the url again', () => {
    expect(
      sharedToNote(payload({ title: ' https://a.test/x ', url: 'https://a.test/x' })).title,
    ).toBe('');
  });

  it('keeps a real title, trimmed', () => {
    expect(sharedToNote(payload({ title: '  Page  ', url: 'https://a.test/x' })).title).toBe(
      'Page',
    );
  });

  it('keeps an empty title empty when there is no url either', () => {
    expect(sharedToNote(payload({ title: '', url: '' })).title).toBe('');
  });

  it('yields an empty note for an image-only share', () => {
    expect(sharedToNote(payload({ fileCount: 1 }))).toEqual({ title: '', body: '' });
  });
});
