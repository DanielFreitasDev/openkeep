// @vitest-environment happy-dom
import { LIMITS } from '@openkeep/shared';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { checkPictures, refusedPicture } from './pictures.js';

const file = (name: string, type: string, bytes = 4) =>
  new File([new Uint8Array(bytes)], name, { type });

/** What the browser reads in each file: a size, or nothing for one it cannot read. */
const measure = (sizes: Record<string, [number, number]>) => {
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => (blob as File).name);
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 0;
      naturalHeight = 0;
      onload = () => {};
      onerror = () => {};
      set src(name: string) {
        const size = sizes[name];
        if (size) [this.naturalWidth, this.naturalHeight] = size;
        queueMicrotask(() => (size ? this.onload() : this.onerror()));
      }
    },
  );
};

const names = (checked: Awaited<ReturnType<typeof checkPictures>>) =>
  checked.pictures.map((p) => p.file.name);

describe('the files picked, dropped or pasted for a note', () => {
  beforeAll(() => initI18n('en'));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('takes the pictures in order, with their size, and refuses the rest at once', async () => {
    measure({ 'a.png': [30, 20], 'b.jpg': [10, 10] });
    const checked = await checkPictures([
      file('a.png', 'image/png'),
      file('notes.txt', 'text/plain'),
      file('b.jpg', 'image/jpg'),
    ]);
    expect(names(checked)).toEqual(['a.png', 'b.jpg']);
    expect(checked.pictures[0]?.size).toEqual({ width: 30, height: 20 });
    expect(checked.refused).toBe(true);
  });

  it('refuses a file too heavy, one with too many pixels and one it cannot read', async () => {
    measure({
      'heavy.png': [10, 10],
      'wide.png': [LIMITS.imageMaxPixels / 1024 + 1, 1024],
      'just.png': [LIMITS.imageMaxPixels / 1024, 1024],
    });
    const checked = await checkPictures([
      file('heavy.png', 'image/png', LIMITS.imageMaxBytes + 1),
      file('wide.png', 'image/png'),
      file('broken.png', 'image/png'),
      file('just.png', 'image/png'),
    ]);
    expect(names(checked)).toEqual(['just.png']);
    expect(checked.refused).toBe(true);
  });

  it('says it in Keep’s words', () => {
    expect(refusedPicture()).toBe(
      'Can’t upload this file. We accept GIF, JPEG, JPG, PNG, WEBP files less than 10MB and 25 megapixels.',
    );
  });
});
