import { describe, expect, it } from 'vitest';
import { buildDocHtml, docName, multipartBody } from './docs.js';

const base = {
  appUrl: 'https://keep.example.com',
  title: '',
  bodyHtml: '',
  items: null,
  images: [],
};

describe('buildDocHtml', () => {
  it('puts the pictures first, then an empty line, the bold title heading and the body', () => {
    const html = buildDocHtml({
      ...base,
      title: 'Plan',
      bodyHtml: '<p>one</p><p>two</p>',
      images: [{ mime: 'image/png', data: Buffer.from('png'), width: 300, height: 200 }],
    });
    expect(html).toContain(
      '<body><p><img src="data:image/png;base64,cG5n" width="300" height="200" alt=""></p><p><br></p><h1><b>Plan</b></h1><p>one</p><p>two</p></body>',
    );
    expect(html).toContain('<title>Plan</title>');
  });

  it('has no heading or empty line when there is no title or picture', () => {
    const html = buildDocHtml({ ...base, bodyHtml: '<p>only text</p>' });
    expect(html).toContain('<body><p>only text</p></body>');
  });

  it('escapes the title and drops anything outside the note vocabulary', () => {
    const html = buildDocHtml({
      ...base,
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
    const html = buildDocHtml({
      ...base,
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
    const html = buildDocHtml({
      ...base,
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
    const html = buildDocHtml({
      ...base,
      title: 'Trip',
      bodyHtml: '<p>Pack light</p>',
      items: [{ text: 'socks', checked: false, indent: 0 }],
    });
    expect(html).toContain('<h1><b>Trip</b></h1><p>Pack light</p><p>☐ socks</p>');
  });
});

describe('docName', () => {
  it('uses the title, else the first line, else Google’s own default', () => {
    expect(docName('  Trip  ', 'body')).toBe('Trip');
    expect(docName('', '\n  first line \nsecond')).toBe('first line');
    expect(docName('', '   ')).toBe('Untitled document');
    expect(docName('x'.repeat(300), '')).toHaveLength(200);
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
