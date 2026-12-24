import { describe, expect, it } from 'vitest';
import { parsePreview } from './fetcher.js';

const page = new URL('https://site.dev/a/page');
const picture = (head: string) => parsePreview(`<head>${head}</head>`, page).imageUrl;

describe('parsePreview', () => {
  it('reads what the page says about itself', () => {
    expect(
      parsePreview(
        `<title>Fallback</title>
         <meta property="og:title" content="A &amp; B">
         <meta name="description" content="About it">
         <meta content="Site" property="og:site_name">
         <link rel="icon" href="/i.png">
         <meta property="og:image" content="/share.png">`,
        page,
      ),
    ).toEqual({
      ok: true,
      title: 'A & B',
      description: 'About it',
      siteName: 'Site',
      faviconUrl: 'https://site.dev/i.png',
      imageUrl: 'https://site.dev/share.png',
    });
  });

  it('falls back to the title tag and the usual place of the icon', () => {
    expect(parsePreview('<title>Only a title</title>', page)).toEqual({
      ok: true,
      title: 'Only a title',
      faviconUrl: 'https://site.dev/favicon.ico',
    });
  });

  it('takes the picture meant for sharing, then the phone icon', () => {
    const touch = '<link rel="apple-touch-icon" sizes="180x180" href="touch.png">';
    const twitter = '<meta name="twitter:image" content="https://cdn.dev/t.png">';
    expect(picture(`${touch}${twitter}<meta property="og:image" content="/og.png">`)).toBe(
      'https://site.dev/og.png',
    );
    expect(picture(touch + twitter)).toBe('https://cdn.dev/t.png');
    expect(picture(`<link href="/src.png" rel="image_src">${touch}`)).toBe(
      'https://site.dev/src.png',
    );
    expect(picture(touch)).toBe('https://site.dev/a/touch.png');
    expect(picture('<link rel="apple-touch-icon-precomposed" href="/p.png">')).toBe(
      'https://site.dev/p.png',
    );
  });

  it('never hands out an address that is not http(s)', () => {
    expect(picture('<meta property="og:image" content="data:image/png;base64,AAAA">')).toBe(
      undefined,
    );
  });
});
