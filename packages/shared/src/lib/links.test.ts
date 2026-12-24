import { describe, expect, it } from 'vitest';
import { LIMITS } from '../constants/limits.js';
import { extractUrls, findLinks, hasWebLink, isOnlyUrls, previewUrls } from './links.js';

/** What each line of a text links, as `text → target`. */
const linked = (text: string, labels: { id: string; name: string }[] = []) =>
  findLinks(text, labels).map((l) => `${text.slice(l.from, l.to)} → ${l.target}`);

describe('findLinks', () => {
  // Each line and its answer were read on keep.google.com on 2026-12-22.
  it.each([
    ['www.google.com', ['www.google.com → http://www.google.com']],
    ['google.com', ['google.com → http://google.com']],
    ['https://example.com.', ['https://example.com → https://example.com']],
    ['(https://example.com/x)', ['https://example.com/x → https://example.com/x']],
    ['a@example.com', ['a@example.com → mailto:a@example.com']],
    ['mailto:b@example.com', ['mailto:b@example.com → mailto:b@example.com']],
    ['example.com.br/path?x=1#y', ['example.com.br/path?x=1#y → http://example.com.br/path?x=1#y']],
    ['ftp://ftp.example.com', ['ftp://ftp.example.com → ftp://ftp.example.com']],
    ['http://localhost:3000', ['http://localhost:3000 → http://localhost:3000']],
    [
      'https://pt.wikipedia.org/wiki/França_(país)',
      ['https://pt.wikipedia.org/wiki/França_(país) → https://pt.wikipedia.org/wiki/França_(país)'],
    ],
    ['HTTPS://EXAMPLE.COM/ABC', ['HTTPS://EXAMPLE.COM/ABC → HTTPS://EXAMPLE.COM/ABC']],
    ['t.me/abc', ['t.me/abc → http://t.me/abc']],
    ['//example.com', ['example.com → http://example.com']],
    ['http://nodot', ['http://nodot → http://nodot']],
    ['read https://example.com/a. Then', ['https://example.com/a → https://example.com/a']],
    [
      'https://example.com/a?b=c&d=e!',
      ['https://example.com/a?b=c&d=e → https://example.com/a?b=c&d=e'],
    ],
    ['foo.bar', []],
    ['file.txt', []],
    ['1.2.3.4', []],
    ['localhost:3000', []],
    ['the end.Then', []],
    ['#travel stays text', []],
  ])('reads %s as Keep does', (text, expected) => {
    expect(linked(text)).toEqual(expected);
  });

  it('needs a word of its own, whatever the alphabet', () => {
    expect(linked('Françaé.com')).toEqual([]);
    expect(linked('site.comé')).toEqual([]);
  });

  it('finds the address a sentence or a name runs into', () => {
    expect(linked('read this.https://example.com/a now')).toEqual([
      'https://example.com/a → https://example.com/a',
    ]);
    expect(linked('here-www.example.com')).toEqual([
      'here-www.example.com → http://here-www.example.com',
    ]);
    expect(linked('ask-mailto:b@example.com')).toEqual([
      'mailto:b@example.com → mailto:b@example.com',
    ]);
    expect(linked('...example.com')).toEqual(['example.com → http://example.com']);
    expect(linked('my_site.example.com')).toEqual(['example.com → http://example.com']);
  });

  it('refuses an e-mail address no server would take', () => {
    expect(linked('.a@example.com')).toEqual([]);
    expect(linked('a..b@example.com')).toEqual([]);
  });

  it('links #label for the labels of the note, and for no other', () => {
    const labels = [
      { id: '1', name: 'Work' },
      { id: '2', name: 'Work plan' },
      { id: '3', name: 'C++ (old)' },
      { id: '4', name: 'Café' },
    ];
    expect(linked('#work and #Work plan, #C++ (old), #café. #travel', labels)).toEqual([
      '#work → 1',
      '#Work plan → 2',
      '#C++ (old) → 3',
      '#café → 4',
    ]);
    const odd = [{ id: 'l5', name: 'to-do / a.b (1|2) [x] {y} ^$*?\\' }];
    expect(linked('#to-do / a.b (1|2) [x] {y} ^$*?\\', odd)).toEqual([
      '#to-do / a.b (1|2) [x] {y} ^$*?\\ → l5',
    ]);
    expect(linked('#Workshop', labels)).toEqual([]);
    expect(linked('https://example.com/#work', labels)).toEqual([
      'https://example.com/#work → https://example.com/#work',
    ]);
  });

  it('stays quick on text made to be slow', () => {
    const start = Date.now();
    findLinks('a.'.repeat(1_000_000));
    findLinks('a-'.repeat(1_000_000));
    findLinks(`https://${'.'.repeat(40_000)}`);
    findLinks('a@'.repeat(20_000));
    expect(Date.now() - start).toBeLessThan(1500);
  });
});

describe('hasWebLink', () => {
  it('counts addresses with and without a scheme, but no e-mail', () => {
    expect(hasWebLink('see https://example.com/x')).toBe(true);
    expect(hasWebLink('see example.com')).toBe(true);
    expect(hasWebLink('write to a@example.com')).toBe(false);
    expect(hasWebLink('no links here')).toBe(false);
  });
});

describe('extractUrls', () => {
  it('takes each address once, without the punctuation around it', () => {
    expect(
      extractUrls('See https://a.dev/x, (https://b.dev) and https://a.dev/x. Not b.dev alone.'),
    ).toEqual(['https://a.dev/x', 'https://b.dev']);
  });

  it('gives a bare host its scheme, and leaves out what a preview cannot ask for', () => {
    expect(extractUrls('google.com www.a.org ftp://b.net c@d.com')).toEqual([
      'http://google.com',
      'http://www.a.org',
    ]);
  });
});

describe('previewUrls', () => {
  it('reads the text first, then the items', () => {
    expect(previewUrls('https://a.dev', [{ text: 'milk' }, { text: 'https://b.dev now' }])).toEqual(
      ['https://a.dev', 'https://b.dev'],
    );
  });

  it('leaves out the ones taken off', () => {
    expect(previewUrls('https://a.dev https://b.dev', [], ['https://a.dev'])).toEqual([
      'https://b.dev',
    ]);
  });

  it('counts the limit after leaving those out', () => {
    const all = Array.from(
      { length: LIMITS.linkPreviewsPerNoteMax + 2 },
      (_, i) => `https://${i}.dev`,
    );
    const shown = previewUrls(all.join('\n'), [], ['https://0.dev']);
    expect(shown).toHaveLength(LIMITS.linkPreviewsPerNoteMax);
    expect(shown[0]).toBe('https://1.dev');
  });

  it('skips an address too long to ask about', () => {
    expect(previewUrls(`https://a.dev/${'x'.repeat(LIMITS.linkUrlMax)}`, [])).toEqual([]);
  });
});

describe('isOnlyUrls', () => {
  it('is true for nothing but the addresses, whatever separates them', () => {
    expect(
      isOnlyUrls('https://a.dev\nhttps://a.dev/b \n', ['https://a.dev', 'https://a.dev/b']),
    ).toBe(true);
  });

  it('is false with words, with an address left over, or with none', () => {
    expect(isOnlyUrls('read https://a.dev', ['https://a.dev'])).toBe(false);
    expect(isOnlyUrls('https://a.dev https://b.dev', ['https://a.dev'])).toBe(false);
    expect(isOnlyUrls('', [])).toBe(false);
    expect(isOnlyUrls('google.com', ['http://google.com'])).toBe(true);
  });
});
