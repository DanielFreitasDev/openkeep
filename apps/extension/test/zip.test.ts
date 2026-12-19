import { crc32, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createZip } from '../scripts/zip.mjs';

/** Reads the archive back through its central directory. */
function readZip(zip: Buffer) {
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  let p = zip.readUInt32LE(end + 16);
  const out: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(p)).toBe(0x02014b50);
    const method = zip.readUInt16LE(p + 10);
    const crc = zip.readUInt32LE(p + 16);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const offset = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const localNameLen = zip.readUInt16LE(offset + 26);
    const data = zip.subarray(offset + 30 + localNameLen, offset + 30 + localNameLen + size);
    const raw = method === 8 ? inflateRawSync(data) : data;
    expect(crc32(raw)).toBe(crc);
    out[name] = raw.toString('utf8');
    p += 46 + nameLen;
  }
  return out;
}

describe('createZip', () => {
  const files = [
    { path: 'b/two.txt', data: Buffer.from('two '.repeat(100)) },
    { path: 'a.json', data: Buffer.from('{"a":1}') },
    { path: 'ünï.txt', data: Buffer.from('unicode name') },
  ];

  it('writes an archive that reads back intact', () => {
    expect(readZip(createZip(files))).toEqual({
      'a.json': '{"a":1}',
      'b/two.txt': 'two '.repeat(100),
      'ünï.txt': 'unicode name',
    });
  });

  it('is byte-for-byte reproducible and independent of input order', () => {
    const first = createZip(files);
    const second = createZip([...files].reverse());
    expect(second.equals(first)).toBe(true);
  });
});
