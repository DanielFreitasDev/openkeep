import { LIMITS } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import {
  buildBlankNote,
  buildNote,
  escapeHtml,
  IMAGE_URL_MAX,
  NOTE_BODY_HTML_MAX,
  NOTE_BODY_TEXT_MAX,
  NOTE_TITLE_MAX,
  noteTitle,
} from '../src/lib/note';

describe('limits', () => {
  it('match the ones the API enforces', () => {
    expect(NOTE_TITLE_MAX).toBe(LIMITS.noteTitleMax);
    expect(NOTE_BODY_TEXT_MAX).toBe(LIMITS.noteBodyTextMax);
    expect(NOTE_BODY_HTML_MAX).toBe(LIMITS.noteBodyHtmlMax);
  });
});

describe('noteTitle', () => {
  it('uses the page title with whitespace collapsed', () => {
    expect(noteTitle('  A  \n Field\tGuide ', 'https://e.com')).toBe('A Field Guide');
  });
  it('falls back to the host, then to the address', () => {
    expect(noteTitle('', 'https://news.example.com/a/b')).toBe('news.example.com');
    expect(noteTitle('   ', 'not a url')).toBe('not a url');
  });
  it('is cut at the API limit without splitting an emoji', () => {
    const title = noteTitle(`${'x'.repeat(NOTE_TITLE_MAX - 2)}😀😀😀`, 'https://e.com');
    expect(title.length).toBeLessThanOrEqual(NOTE_TITLE_MAX);
    expect(title.endsWith('…')).toBe(true);
    expect(title).not.toMatch(/[\ud800-\udbff]…$/);
  });
});

describe('buildNote', () => {
  it('puts the link first, then the comment, then the quoted selection', () => {
    const note = buildNote({
      title: 'Lighthouses',
      url: 'https://e.com/a?x=1&y=2',
      selection: 'The lens bends light.',
      comment: 'Read later',
    });
    expect(note.title).toBe('Lighthouses');
    expect(note.bodyHtml).toBe(
      '<p><a href="https://e.com/a?x=1&amp;y=2">https://e.com/a?x=1&amp;y=2</a></p>' +
        '<p>Read later</p>' +
        '<blockquote><p>The lens bends light.</p></blockquote>',
    );
    expect(note.truncated).toBe(false);
  });

  it('saves a whole page as title plus link only', () => {
    expect(buildNote({ title: 'T', url: 'https://e.com/' }).bodyHtml).toBe(
      '<p><a href="https://e.com/">https://e.com/</a></p>',
    );
  });

  it('turns blank lines into paragraphs and single newlines into line breaks', () => {
    const { bodyHtml } = buildNote({
      title: 'T',
      url: 'https://e.com/',
      selection: 'one\ntwo\r\n\r\nthree',
    });
    expect(bodyHtml).toContain('<blockquote><p>one<br />two</p><p>three</p></blockquote>');
  });

  it('escapes markup in every field, so a page cannot inject HTML into a note', () => {
    const { title, bodyHtml } = buildNote({
      title: '<img src=x onerror=alert(1)>',
      url: 'https://e.com/?q="><script>alert(1)</script>',
      selection: '<script>alert(1)</script> & "quotes" \'single\'',
      comment: '<b>bold?</b>',
    });
    expect(bodyHtml).not.toMatch(/<(script|img|b)[ >]/);
    expect(bodyHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;');
    expect(bodyHtml).toContain('&lt;b&gt;bold?&lt;/b&gt;');
    // The title is plain text in the API (the client escapes it on display).
    expect(title).toBe('<img src=x onerror=alert(1)>');
  });

  it('does not link addresses the sanitizer would reject', () => {
    for (const url of [
      'chrome://extensions',
      'file:///etc/hosts',
      'javascript:alert(1)',
      'about:blank',
    ]) {
      const { bodyHtml } = buildNote({ title: 'T', url });
      expect(bodyHtml).not.toContain('<a ');
      expect(bodyHtml).toContain(escapeHtml(url));
    }
  });

  it('removes control characters but keeps tabs and newlines', () => {
    const { bodyHtml } = buildNote({
      title: 'T',
      url: 'https://e.com/',
      selection: 'a\u0000b\u0007c\td\ne',
    });
    expect(bodyHtml).toContain('<p>abc\td<br />e</p>');
  });

  it('shortens a huge selection to the plain-text limit and says so', () => {
    const note = buildNote({
      title: 'T',
      url: 'https://e.com/',
      selection: 'word '.repeat(10_000),
    });
    expect(note.truncated).toBe(true);
    const text = note.bodyHtml.replace(/<[^>]+>/g, '');
    expect(text.length).toBeLessThanOrEqual(NOTE_BODY_TEXT_MAX);
    expect(note.bodyHtml.endsWith('…</p></blockquote>')).toBe(true);
  });

  it('keeps the comment whole and cuts the quote when both do not fit', () => {
    const note = buildNote({
      title: 'T',
      url: 'https://e.com/',
      comment: 'c'.repeat(5_000),
      selection: 's'.repeat(30_000),
    });
    expect(note.bodyHtml).toContain('c'.repeat(5_000));
    expect(note.truncated).toBe(true);
  });

  it('stays under the HTML limit even when escaping inflates every character', () => {
    const note = buildNote({ title: 'T', url: 'https://e.com/', selection: '"'.repeat(19_000) });
    expect(note.bodyHtml.length).toBeLessThanOrEqual(NOTE_BODY_HTML_MAX);
    expect(note.truncated).toBe(true);
  });
});

describe('image clips', () => {
  it('links the image after the page when its bytes could not be saved', () => {
    const note = buildNote({
      title: 'T',
      url: 'https://e.com/page',
      imageUrl: 'https://cdn.e.com/a&b.png',
    });
    expect(note.bodyHtml).toBe(
      '<p><a href="https://e.com/page">https://e.com/page</a></p><p><a href="https://cdn.e.com/a&amp;b.png">https://cdn.e.com/a&amp;b.png</a></p>',
    );
  });

  it('leaves out an image address that is not a web address or is absurdly long', () => {
    const page = '<p><a href="https://e.com/p">https://e.com/p</a></p>';
    for (const imageUrl of [`data:image/png;base64,${'A'.repeat(100)}`, 'blob:https://e.com/x']) {
      expect(buildNote({ title: 'T', url: 'https://e.com/p', imageUrl }).bodyHtml).toBe(page);
    }
    const long = `https://cdn.e.com/${'a'.repeat(IMAGE_URL_MAX)}`;
    expect(buildNote({ title: 'T', url: 'https://e.com/p', imageUrl: long }).bodyHtml).toBe(page);
  });
});

describe('buildBlankNote', () => {
  it('carries only what was typed: no link, no page title', () => {
    expect(buildBlankNote({ title: ' Shopping ', text: 'milk\n\neggs & <b>' })).toEqual({
      title: 'Shopping',
      bodyHtml: '<p>milk</p><p>eggs &amp; &lt;b&gt;</p>',
      truncated: false,
    });
  });

  it('is empty when nothing was typed, and cuts text that is too long', () => {
    expect(buildBlankNote({ title: '', text: '' })).toMatchObject({ title: '', bodyHtml: '' });
    const long = buildBlankNote({ title: '', text: 'word '.repeat(10_000) });
    expect(long.truncated).toBe(true);
    expect(long.bodyHtml.length).toBeLessThanOrEqual(NOTE_BODY_HTML_MAX);
  });
});
