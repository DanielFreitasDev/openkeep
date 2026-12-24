import { describe, expect, it } from 'vitest';
import { dropWhatMayNotBeKept, mayBeKept } from './kept-responses.js';

const revealed = () => new Response('secret', { headers: { 'x-openkeep-revealed': '1' } });

describe('what the service worker keeps', () => {
  it('is a whole answer to a session that has unlocked nothing', () => {
    expect(mayBeKept(new Response('picture'))).toBe(true);
    for (const status of [204, 206, 401, 404, 429, 500, 503]) {
      expect(mayBeKept(new Response(null, { status })), String(status)).toBe(false);
    }
    expect(mayBeKept(revealed())).toBe(false);
  });

  it('and what earlier builds kept beyond that is let go', async () => {
    const files = new Map([
      ['/api/attachments/1/file', new Response('picture')],
      ['/api/attachments/2/file', new Response('{}', { status: 401 })],
      ['/api/attachments/3/file', new Response('{}', { status: 500 })],
      ['/api/attachments/4/file', revealed()],
    ]);
    const cache = {
      keys: async () => [...files.keys()],
      match: async (url: string) => files.get(url),
      delete: async (url: string) => files.delete(url),
    } as unknown as Cache;
    await dropWhatMayNotBeKept({ open: async () => cache }, ['attachments']);
    expect([...files.keys()]).toEqual(['/api/attachments/1/file']);
  });
});
