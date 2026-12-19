// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { inertLinks } from './card-html.js';

describe('inertLinks', () => {
  it('turns every link into a styled span and keeps its content', () => {
    const out = inertLinks(
      '<p>see <a href="https://example.com" rel="noopener">the <b>site</b></a> and <a href="/x">x</a></p>',
    );
    expect(out).toBe(
      '<p>see <span class="note-link">the <b>site</b></span> and <span class="note-link">x</span></p>',
    );
  });

  it('hands html without links straight back', () => {
    const html = '<p>no <abbr>links</abbr> &amp; here</p>';
    expect(inertLinks(html)).toBe(html);
  });

  it('keeps search highlights inside a link', () => {
    expect(inertLinks('<a href="https://a.b"><mark class="search-match">a</mark>.b</a>')).toBe(
      '<span class="note-link"><mark class="search-match">a</mark>.b</span>',
    );
  });
});
