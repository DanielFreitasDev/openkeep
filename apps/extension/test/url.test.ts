import { describe, expect, it } from 'vitest';
import { looksLikeToken, noteUrl, originPattern, parseInstanceUrl } from '../src/lib/url';

describe('parseInstanceUrl', () => {
  it.each([
    ['https://keep.example.com', 'https://keep.example.com'],
    ['https://keep.example.com/', 'https://keep.example.com'],
    ['  https://keep.example.com/?x=1#top  ', 'https://keep.example.com'],
    ['keep.example.com', 'https://keep.example.com'],
    ['KEEP.Example.com:8443', 'https://keep.example.com:8443'],
    ['http://localhost:3000', 'http://localhost:3000'],
    ['http://127.0.0.1:5173/', 'http://127.0.0.1:5173'],
    ['http://192.168.1.20:3000', 'http://192.168.1.20:3000'],
    ['http://10.0.0.5', 'http://10.0.0.5'],
    ['http://172.16.0.9', 'http://172.16.0.9'],
    ['http://nas', 'http://nas'],
    ['http://keep.local', 'http://keep.local'],
    ['http://[::1]:3000', 'http://[::1]:3000'],
  ])('accepts %s', (input, origin) => {
    expect(parseInstanceUrl(input)).toEqual({ ok: true, origin });
  });

  it.each([
    ['', /Enter the address/],
    ['   ', /Enter the address/],
    ['ftp://keep.example.com', /must start with https/],
    ['javascript://x', /must start with https/],
    ['chrome-extension://abc', /must start with https/],
    ['https://user:pw@keep.example.com', /username and password/],
    ['http://keep.example.com', /Use https/],
    ['http://172.32.0.1', /Use https/],
    ['http://8.8.8.8', /Use https/],
    ['https://keep.example.com/app', /without a path/],
    ['https://', /not a valid address/],
    ['https://exa mple.com', /not a valid address/],
  ])('rejects %j', (input, message) => {
    const result = parseInstanceUrl(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(message);
  });
});

describe('url helpers', () => {
  it('builds the host permission pattern for exactly one origin', () => {
    expect(originPattern('https://keep.example.com')).toBe('https://keep.example.com/*');
    expect(originPattern('http://localhost:3000')).toBe('http://localhost:3000/*');
  });

  it('builds the link that opens a note in the instance', () => {
    expect(noteUrl('https://keep.example.com', '0195e5f0-1111-7222-8333-444455556666')).toBe(
      'https://keep.example.com/?note=0195e5f0-1111-7222-8333-444455556666',
    );
  });

  it('recognises a personal access token by its prefix and length', () => {
    expect(looksLikeToken(`okp_${'a'.repeat(43)}`)).toBe(true);
    expect(looksLikeToken('okp_short')).toBe(false);
    expect(looksLikeToken(`Bearer okp_${'a'.repeat(43)}`)).toBe(false);
    expect(looksLikeToken(`sk_${'a'.repeat(43)}`)).toBe(false);
  });
});
