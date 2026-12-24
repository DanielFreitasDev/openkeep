import { describe, expect, it } from 'vitest';
import { buildDocHtml, type DocNote, docName, multipartBody } from './docs.js';

const base: DocNote = { title: '', bodyHtml: '', items: null, images: [] };
const htmlOf = (...notes: Partial<DocNote>[]) =>
  buildDocHtml(
    'Doc',
    notes.map((n) => ({ ...base, ...n })),
    'https://keep.example.com',
  );
const picture = (width: number, height: number) => ({
  mime: 'image/png',
  data: Buffer.from('png'),
  width,
  height,
});

describe('buildDocHtml', () => {
  it('puts the pictures first, then an empty line, the bold title heading and the body', () => {
    const html = htmlOf({
      title: 'Plan',
      bodyHtml: '<p>one</p><p>two</p>',
      images: [picture(300, 200)],
    });
    expect(html).toContain(
      '<body><p><img src="data:image/png;base64,cG5n" width="300" height="200" alt=""></p><p><br></p><h1><b>Plan</b></h1><p>one</p><p>two</p></body>',
    );
    expect(html).toContain('<title>Doc</title>');
  });

  it('shows a picture on its own up to 600px wide, and several up to 300, side by side', () => {
    expect(htmlOf({ images: [picture(1600, 800)] })).toContain('width="600" height="300"');
    const several = htmlOf({ images: [picture(1600, 800), picture(200, 100)] });
    expect(several).toMatch(/<p><img [^>]*width="300" height="150"[^>]*><img [^>]*width="200"/);
  });

  it('sets several notes two empty lines apart', () => {
    const html = htmlOf({ title: 'One', bodyHtml: '<p>1</p>' }, { bodyHtml: '<p>2</p>' });
    expect(html).toContain('<body><h1><b>One</b></h1><p>1</p><br><br><p>2</p></body>');
  });

  it('has no heading or empty line when there is no title or picture', () => {
    const html = htmlOf({ bodyHtml: '<p>only text</p>' });
    expect(html).toContain('<body><p>only text</p></body>');
  });

  it('escapes the title and drops anything outside the note vocabulary', () => {
    const html = htmlOf({
      title: '<script>x</script>',
      bodyHtml:
        '<p onclick="x()">hi<script>alert(1)</script><img src="https://evil.example/x.png"></p>',
    });
    expect(html).toContain('<h1><b>&lt;script&gt;x&lt;/script&gt;</b></h1>');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('alert');
    expect(html).not.toContain('evil.example');
  });

  it('turns note links into links back to the instance and keeps web links', () => {
    const html = htmlOf({
      bodyHtml:
        '<p><a href="?note=0190a5f0-0000-7000-8000-000000000001">n</a> <a href="https://example.com/a" target="_blank">w</a> <a href="javascript:alert(1)">j</a></p>',
    });
    expect(html).toContain(
      'href="https://keep.example.com/?note=0190a5f0-0000-7000-8000-000000000001"',
    );
    expect(html).toContain('<a href="https://example.com/a">w</a>');
    expect(html).not.toContain('javascript');
  });

  it('writes a checklist as ticked and unticked lines, indented as in the note', () => {
    const html = htmlOf({
      title: 'List',
      // A blank leftover body (an old editor bug wrote these over lists) is not text.
      bodyHtml: '<p></p>',
      items: [
        { text: 'a < b', checked: false, indent: 0 },
        { text: 'done', checked: true, indent: 1 },
      ],
    });
    expect(html).toContain(
      '<h1><b>List</b></h1><p>☐ a &lt; b</p><p style="margin-left:36pt">☑ <s>done</s></p>',
    );
  });

  it('writes a mixed note’s text, then its checklist (DECISIONS #72)', () => {
    const html = htmlOf({
      title: 'Trip',
      bodyHtml: '<p>Pack light</p>',
      items: [{ text: 'socks', checked: false, indent: 0 }],
    });
    expect(html).toContain('<h1><b>Trip</b></h1><p>Pack light</p><p>☐ socks</p>');
  });
});

describe('docName', () => {
  it('is the title of its one note, or the name it was given', () => {
    expect(docName([{ title: '  Trip  ' }], 'Notes')).toBe('Trip');
    expect(docName([{ title: '' }], 'Notes')).toBe('Notes');
    expect(docName([{ title: 'Trip' }, { title: 'Food' }], 'Notes')).toBe('Notes');
    expect(docName([{ title: ' ' }])).toBe('OpenKeep Document');
    expect(docName([{ title: 'x'.repeat(300) }])).toHaveLength(200);
  });
});

describe('multipartBody', () => {
  it('sends the metadata, then the HTML, under one boundary', () => {
    const { body, contentType } = multipartBody({ name: 'N' }, '<p>é</p>');
    const boundary = /boundary=(.+)$/.exec(contentType)?.[1];
    expect(contentType).toMatch(/^multipart\/related; boundary=openkeep-[0-9a-f]{24}$/);
    expect(body.toString('utf8')).toBe(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"name":"N"}\r\n` +
        `--${boundary}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n<p>é</p>\r\n--${boundary}--\r\n`,
    );
  });
});
