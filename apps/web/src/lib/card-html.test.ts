// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  type CardLinks,
  cardHtml,
  cardTitleHtml,
  cutPoint,
  cutTitle,
  wholeHtml,
} from './card-html.js';

const links: CardLinks = {
  labels: [{ id: 'l1', name: 'Trips' }],
  labelHref: (id) => `#label/${id}`,
};
const OUT = 'draggable="false" target="_blank" rel="noopener noreferrer nofollow"';
const body = (html: string, limit = 400) => cardHtml(html, { limit, links });
/** What is left once the tags are gone, a line per block. */
const words = (html: string) =>
  html
    .replace(/<\/(p|h1|li)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .trimEnd()
    .split('\n');

describe('cutPoint', () => {
  it('stops at the last space up to the limit', () => {
    expect(cutPoint('one two three', 9)).toBe(7);
    expect(cutPoint('one two three', 7)).toBe(7);
    expect(cutPoint('one\ntwo three', 4)).toBe(3);
  });

  it('lets a longer first word through', () => {
    expect(cutPoint('extraordinary note', 5)).toBe(13);
    expect(cutPoint('extraordinary', 5)).toBeNull();
  });

  it('leaves what fits alone', () => {
    expect(cutPoint('one two', 7)).toBeNull();
  });
});

describe('cutTitle', () => {
  it('drops the word that reaches the limit', () => {
    expect(cutTitle('one two three four', 9)).toBe('one two…');
    // The space after "two" is where the limit falls: that word goes too (Keep).
    expect(cutTitle('one two three four', 7)).toBe('one…');
  });

  it('leaves a short title, and a single long word, whole', () => {
    expect(cutTitle('one two', 7)).toBe('one two');
    expect(cutTitle('extraordinary', 5)).toBe('extraordinary');
  });
});

describe('cardHtml', () => {
  it('links the addresses of the text', () => {
    expect(body('<p>see example.com/x, now</p>')).toBe(
      `<p>see <a href="http://example.com/x" class="card-link" ${OUT}>example.com/x</a>, now</p>`,
    );
  });

  it("links #label in the app, for the note's own labels", () => {
    expect(body('<p>#trips #work</p>')).toBe(
      '<p><a href="#label/l1" data-label="l1" class="card-link" draggable="false">#trips</a> #work</p>',
    );
  });

  it('keeps one link over words formatted in two ways', () => {
    const out = body('<p>www.<strong>example.com</strong>/a b</p>');
    expect(out.match(/<a /g)).toHaveLength(1);
    expect(words(out)).toEqual(['www.example.com/a b']);
    expect(out).toContain('<strong>example.com</strong>/a</a> b');
  });

  it('leaves code alone and dresses the links already there', () => {
    expect(body('<p><code>example.com</code></p>')).toBe('<p><code>example.com</code></p>');
    const out = body('<p><a href="https://a.dev" rel="x">example.com</a></p>');
    expect(out.match(/<a /g)).toHaveLength(1);
    expect(out).toContain('href="https://a.dev"');
    expect(out).toContain('class="card-link"');
  });

  it('marks blank lines, and only those', () => {
    expect(body('<p>a</p><p></p><p><br></p><p>b<br><br>c</p>')).toBe(
      '<p>a</p><p class="blank-line"></p><p class="blank-line"></p>' +
        '<p>b<br><span class="blank-line"></span>c</p>',
    );
  });

  it('shows fourteen lines and a "…" under them', () => {
    const lines = Array.from({ length: 16 }, (_, i) => `<p>l${i + 1}</p>`);
    expect(words(body(lines.slice(0, 14).join('')))).toHaveLength(14);
    const cut = words(body(lines.join('')));
    expect(cut).toHaveLength(15);
    expect(cut.slice(-2)).toEqual(['l14', '…']);
  });

  it('counts blank lines, breaks and list items as lines', () => {
    const cut = words(body(`<ul>${'<li><p>a</p></li>'.repeat(20)}</ul>`));
    expect(cut.filter((l) => l === 'a')).toHaveLength(14);
    expect(body(`<p>${'a<br>'.repeat(20)}</p>`).match(/a/g)).toHaveLength(14);
    expect(body('<p></p>'.repeat(20)).match(/<p/g)).toHaveLength(15);
  });

  it('cuts a long text at a word, with the "…" on it and its format kept', () => {
    expect(body('<p>one two <strong>three four</strong> five</p><p>six</p>', 14)).toBe(
      '<p>one two <strong>three…</strong></p>',
    );
    // 400 characters in the grid: 399 of these and the "…" (Keep, "OKP corte 400").
    expect(words(body(`<p>${'x '.repeat(300)}</p>`))[0]).toHaveLength(400);
  });

  it('never cuts an address in two', () => {
    const out = body('<p>read https://example.com/a/long/address today</p>', 20);
    expect(words(out)).toEqual(['read…']);
    expect(body('<p>https://example.com/a and more</p>', 23)).toContain(
      'href="https://example.com/a"',
    );
  });

  it('adds nothing where nothing was cut', () => {
    expect(body(`<p>${'a'.repeat(400)}</p>`)).toBe(`<p>${'a'.repeat(400)}</p>`);
  });
});

describe('cardTitleHtml', () => {
  it('escapes, cuts and links', () => {
    expect(cardTitleHtml('<b> & example.com', 60, links)).toBe(
      `&lt;b&gt; &amp; <a href="http://example.com" class="card-link" ${OUT}>example.com</a>`,
    );
    expect(cardTitleHtml('one two three', 9, links)).toBe('one two…');
  });
});

describe('wholeHtml', () => {
  it('links the addresses, cuts nothing and leaves #words alone', () => {
    const html = `<p>see example.com #Trips</p>${'<p>line</p>'.repeat(20)}<p>${'word '.repeat(200)}</p>`;
    expect(wholeHtml(html)).toBe(
      html.replace(
        'example.com',
        `<a href="http://example.com" class="card-link" ${OUT}>example.com</a>`,
      ),
    );
  });
});
