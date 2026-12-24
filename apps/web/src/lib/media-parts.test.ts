import { describe, expect, it } from 'vitest';
import { partOfFile } from './media-parts.js';

const file = (headers: Record<string, string> = { 'content-length': '10' }) =>
  new Response('0123456789', { headers: { 'content-type': 'audio/webm', ...headers } });

const read = async (res: Response) => ({
  status: res.status,
  range: res.headers.get('content-range'),
  length: res.headers.get('content-length'),
  text: await res.text(),
});

describe('partOfFile', () => {
  it.each([
    ['bytes=0-', { range: 'bytes 0-9/10', length: '10', text: '0123456789' }],
    ['bytes=0-1', { range: 'bytes 0-1/10', length: '2', text: '01' }],
    ['bytes=4-', { range: 'bytes 4-9/10', length: '6', text: '456789' }],
    ['bytes=4-600', { range: 'bytes 4-9/10', length: '6', text: '456789' }],
  ])('cuts %s out of the whole file', async (range, part) => {
    expect(await read(await partOfFile(file(), range))).toEqual({ status: 206, ...part });
  });

  it('keeps the type of the file, and counts its bytes when nobody told how many', async () => {
    const part = await partOfFile(file({}), 'bytes=0-');
    expect(part.headers.get('content-type')).toBe('audio/webm');
    expect(part.headers.get('content-range')).toBe('bytes 0-9/10');
  });

  it('has nothing past the end', async () => {
    expect((await partOfFile(file(), 'bytes=10-')).status).toBe(416);
  });

  it('answers with the file itself to anything else, and passes a refusal on', async () => {
    const whole = file();
    expect(await partOfFile(whole, 'bytes=-3')).toBe(whole);
    const refused = new Response('{}', { status: 404 });
    expect(await partOfFile(refused, 'bytes=0-')).toBe(refused);
  });
});
