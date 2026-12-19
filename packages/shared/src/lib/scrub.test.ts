import { describe, expect, it } from 'vitest';
import { scrubFramePath, scrubRoute, scrubStack, scrubText } from './scrub.js';

describe('scrubText', () => {
  it('removes emails, ids, tokens and credentials from a message', () => {
    const out = scrubText(
      'user ana@example.com note 0190a8f2-1c3b-7d4e-8f50-123456789abc token=abc123 ' +
        'Bearer okp_1234567890abcdef cookie: better-auth.session_token=ZZZ',
    );
    expect(out).not.toContain('ana@example.com');
    expect(out).not.toContain('0190a8f2');
    expect(out).not.toContain('abc123');
    expect(out).not.toContain('okp_1234567890abcdef');
    expect(out).not.toContain('ZZZ');
    expect(out).toContain('[email]');
    expect(out).toContain('[id]');
  });

  it('drops what an ORM echoes of a failed query, which holds the note', () => {
    const out = scrubText(
      'Failed query: insert into "notes" ("title") values ($1)\nparams: my secret diary entry',
    );
    expect(out).toBe('Failed query [details removed]');
    expect(scrubText('boom\nparams: hunter2')).not.toContain('hunter2');
  });

  it('empties quoted prose but keeps short quoted names and apostrophes', () => {
    expect(scrubText('could not save "my secret diary entry" now')).toBe(
      'could not save "[text]" now',
    );
    expect(scrubText("failed on 'buy milk, eggs' and `more words here`")).toBe(
      "failed on '[text]' and `[text]`",
    );
    expect(scrubText('JSON said "it\'s a private list" ok')).toBe('JSON said "[text]" ok');
    expect(scrubText("Cannot read properties of undefined (reading 'map')")).toBe(
      "Cannot read properties of undefined (reading 'map')",
    );
    expect(scrubText("the user's note can't load")).toBe("the user's note can't load");
    expect(scrubText('violates unique constraint "notes_pkey"')).toBe(
      'violates unique constraint "notes_pkey"',
    );
  });

  it('removes query strings and long opaque tokens', () => {
    expect(scrubText('GET /api/search?q=my+private+words&x=1 failed')).toBe(
      'GET /api/search?[query] failed',
    );
    const share = 'Zm9vYmFyYmF6cXV4cXV1eHF1dXhxdXV4cXV1eA';
    expect(scrubText(`link /s/${share}`)).toBe('link /s/[token]');
    expect(scrubText('hash 9f86d081884c7d659a2f')).toBe('hash [token]');
  });

  it('keeps ordinary error text and caps its length', () => {
    expect(scrubText("Cannot read properties of undefined (reading 'map')")).toBe(
      "Cannot read properties of undefined (reading 'map')",
    );
    expect(scrubText('word '.repeat(400))).toHaveLength(500);
    expect(scrubText(undefined)).toBe('');
  });
});

describe('scrubRoute', () => {
  it('keeps route words and masks everything id-like, query and origin included', () => {
    expect(scrubRoute('https://keep.example.com/search?q=secret')).toBe('/search');
    expect(scrubRoute('/s/Zm9vYmFy123')).toBe('/s/:id');
    expect(scrubRoute('/label/0190a8f2-1c3b-7d4e-8f50-123456789abc?note=1#x')).toBe('/label/:id');
    expect(scrubRoute('/search/ana@example.com')).toBe('/search/:id');
    expect(scrubRoute(undefined)).toBe('');
  });
});

describe('scrubStack', () => {
  it('turns a V8 stack into frames without machine paths, newest last', () => {
    const frames = scrubStack(
      [
        'Error: boom',
        '    at handler (/home/ana/proj/apps/server/src/modules/notes/routes.ts:12:5)',
        '    at async /home/ana/proj/node_modules/fastify/lib/route.js:99:1',
      ].join('\n'),
    );
    expect(frames.map((f) => f.filename)).toEqual([
      'node_modules/fastify/lib/route.js',
      'src/modules/notes/routes.ts',
    ]);
    expect(frames[1]).toMatchObject({ function: 'handler', lineno: 12, colno: 5, in_app: true });
    expect(frames[0]?.in_app).toBe(false);
    expect(JSON.stringify(frames)).not.toContain('ana');
  });

  it('reads a Firefox stack and strips the origin and query from asset urls', () => {
    const frames = scrubStack('render@https://keep.example.com/assets/index-Ab12.js?v=3:10:20');
    expect(frames).toEqual([
      { function: 'render', filename: 'assets/index-Ab12.js', lineno: 10, colno: 20, in_app: true },
    ]);
  });

  it('survives junk', () => {
    expect(scrubStack(undefined)).toEqual([]);
    expect(scrubStack('no frames here')).toEqual([]);
    expect(scrubFramePath('')).toBe('');
  });
});
