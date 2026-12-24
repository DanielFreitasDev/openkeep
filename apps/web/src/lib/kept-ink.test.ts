// @vitest-environment happy-dom
import type { Attachment, DrawingData } from '@openkeep/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isInkKept, keepInk } from './kept-ink.js';

const ink = (width: number) => ({ version: 1, width, strokes: [] }) as unknown as DrawingData;
const drawing = (id: string, updatedAt: string) => ({ id, updatedAt }) as Attachment;
const OLD = '2026-12-01T10:00:00.000Z';
const NEW = '2026-12-02T10:00:00.000Z';

/** The worker's cache, by address. */
let kept: Map<string, Response>;
const address = (key: string | URL | Request) =>
  new URL(key instanceof Request ? key.url : key, window.location.origin).href;

beforeEach(() => {
  kept = new Map();
  const cache = {
    put: async (key: string | URL, res: Response) => void kept.set(address(key), res),
    keys: async () => [...kept.keys()].map((url) => ({ url })),
    delete: async (url: string) => kept.delete(url),
  };
  vi.stubGlobal('caches', {
    open: async () => cache,
    match: async (key: string) => kept.get(address(key)),
  });
  vi.stubGlobal('navigator', { serviceWorker: { controller: {} } });
});
afterEach(() => vi.unstubAllGlobals());

describe('the ink kept on this device', () => {
  it('is there for the drawing as it was sent, and for no other version of it', async () => {
    await keepInk(drawing('d1', NEW), ink(800));
    expect(await isInkKept(drawing('d1', NEW))).toBe(true);
    expect(await isInkKept(drawing('d1', OLD))).toBe(false);
    expect(await isInkKept(drawing('d2', NEW))).toBe(false);
    const [answer] = kept.values();
    expect(await answer?.json()).toEqual(ink(800));
  });

  it('takes the place of what was there of the same drawing, and of nothing else', async () => {
    await keepInk(drawing('d1', OLD), ink(1));
    await keepInk(drawing('d2', OLD), ink(2));
    kept.set(address('/api/attachments/d1/file'), new Response());
    await keepInk(drawing('d1', NEW), ink(3));
    expect(await isInkKept(drawing('d1', OLD))).toBe(false);
    expect(await isInkKept(drawing('d1', NEW))).toBe(true);
    expect(await isInkKept(drawing('d2', OLD))).toBe(true);
    expect(kept.size).toBe(3);
  });

  it('is nothing without a worker to answer with it', async () => {
    vi.stubGlobal('navigator', { serviceWorker: { controller: null } });
    await keepInk(drawing('d1', NEW), ink(800));
    expect(kept.size).toBe(0);
    // A page served without TLS has no caches at all.
    vi.unstubAllGlobals();
    expect('caches' in globalThis).toBe(false);
    expect(await isInkKept(drawing('d1', NEW))).toBe(false);
  });
});
