import { createHash, randomBytes } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Storage } from '../../src/lib/storage.js';
import { DiskStorage } from '../../src/lib/storage-disk.js';
import { S3Storage } from '../../src/lib/storage-s3.js';
import { collect } from '../helpers.js';
import { type S3TestServer, startS3Server } from '../s3-server.js';

/**
 * The contract both drivers keep, run against each: a real directory and a real
 * S3-compatible server. A behavior that differs between them is a bug in one of the two.
 */
let server: S3TestServer;
const tmpDirs: string[] = [];

async function tmpDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'openkeep-storage-'));
  tmpDirs.push(dir);
  return dir;
}

beforeAll(async () => {
  server = await startS3Server();
}, 300_000);

afterAll(async () => {
  await server.stop();
  await Promise.all(tmpDirs.map((dir) => fsp.rm(dir, { recursive: true, force: true })));
});

const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

async function drain(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

const drivers: { name: string; make: () => Promise<Storage> }[] = [
  { name: 'disk', make: async () => new DiskStorage(await tmpDir()) },
  {
    name: 's3',
    make: async () =>
      new S3Storage(await server.newBucket('inst/'), new DiskStorage(await tmpDir())),
  },
];

describe.each(drivers)('storage contract — $name', ({ make }) => {
  let storage: Storage;
  beforeAll(async () => {
    storage = await make();
    await storage.init();
  });

  it('round-trips a buffer, reporting its size', async () => {
    const key = storage.newKey('png');
    const data = randomBytes(2048);
    await storage.write('attachments', key, data);
    expect(await storage.stat('attachments', key)).toEqual({ size: 2048 });
    expect(await storage.exists('attachments', key)).toBe(true);
    const opened = await storage.open('attachments', key);
    expect(opened?.size).toBe(2048);
    expect((await drain(opened!.stream)).equals(data)).toBe(true);
  });

  it('opens a part of an object, reporting the size of the part', async () => {
    const key = storage.newKey('webm');
    const data = randomBytes(2048);
    await storage.write('attachments', key, data);
    for (const [start, end] of [
      [0, 1],
      [100, 299],
      [2000, 2047],
    ] as const) {
      const opened = await storage.open('attachments', key, { start, end });
      expect(opened?.size).toBe(end - start + 1);
      expect((await drain(opened!.stream)).equals(data.subarray(start, end + 1))).toBe(true);
    }
  });

  it('answers null for an object that is not there, on every read', async () => {
    const key = storage.newKey('bin');
    expect(await storage.open('attachments', key)).toBeNull();
    expect(await storage.open('attachments', key, { start: 0, end: 1 })).toBeNull();
    expect(await storage.stat('thumbs', key)).toBeNull();
    expect(await storage.exists('attachments', key)).toBe(false);
  });

  it('keeps the areas apart', async () => {
    const key = storage.newKey('webp');
    await storage.write('thumbs', key, Buffer.from('thumb'));
    expect(await storage.exists('thumbs', key)).toBe(true);
    expect(await storage.exists('attachments', key)).toBe(false);
  });

  it('overwrites in place', async () => {
    const key = storage.newKey('bin');
    await storage.write('attachments', key, Buffer.from('first'));
    await storage.write('attachments', key, Buffer.from('second!'));
    expect((await storage.stat('attachments', key))?.size).toBe(7);
  });

  it('streams a large object in and out intact (multipart on S3)', async () => {
    const key = storage.newKey('bin');
    // 20 MiB: three 8 MiB parts on S3. Built from chunks, so it is never one buffer.
    const chunks = Array.from({ length: 20 }, () => randomBytes(1024 * 1024));
    const expected = sha256(Buffer.concat(chunks));
    await storage.write('attachments', key, Readable.from(chunks));
    expect((await storage.stat('attachments', key))?.size).toBe(20 * 1024 * 1024);
    const opened = await storage.open('attachments', key);
    const hash = createHash('sha256');
    let bytes = 0;
    for await (const chunk of opened!.stream) {
      hash.update(chunk as Buffer);
      bytes += (chunk as Buffer).length;
    }
    expect(bytes).toBe(20 * 1024 * 1024);
    expect(hash.digest('hex')).toBe(expected);
  }, 60_000);

  it('leaves nothing behind when a stream fails midway', async () => {
    const key = storage.newKey('bin');
    async function* broken() {
      yield randomBytes(1024 * 1024);
      throw new Error('upstream died');
    }
    await expect(storage.write('attachments', key, Readable.from(broken()))).rejects.toThrow();
    expect(await storage.exists('attachments', key)).toBe(false);
    // ...and does not clobber an object that was already there.
    await storage.write('attachments', key, Buffer.from('kept'));
    await expect(storage.write('attachments', key, Readable.from(broken()))).rejects.toThrow();
    expect((await drain((await storage.open('attachments', key))!.stream)).toString()).toBe('kept');
  });

  it('copies an object under a new key, and reports a missing source', async () => {
    const from = storage.newKey('bin');
    const to = storage.newKey('bin');
    const data = randomBytes(5000);
    await storage.write('attachments', from, data);
    expect(await storage.copy('attachments', from, to)).toBe(true);
    expect((await drain((await storage.open('attachments', to))!.stream)).equals(data)).toBe(true);
    // The copy is independent of its source.
    await storage.remove('attachments', from);
    expect(await storage.exists('attachments', to)).toBe(true);
    expect(await storage.copy('attachments', storage.newKey('bin'), storage.newKey('bin'))).toBe(
      false,
    );
  });

  it('removes idempotently', async () => {
    const key = storage.newKey('bin');
    await storage.write('attachments', key, Buffer.from('x'));
    await storage.remove('attachments', key);
    await storage.remove('attachments', key);
    expect(await storage.exists('attachments', key)).toBe(false);
  });

  it('lists an area with sizes and mtimes, and only that area', async () => {
    const fresh = await make();
    await fresh.init();
    const a = fresh.newKey('bin');
    const b = fresh.newKey('bin');
    await fresh.write('attachments', a, Buffer.from('aaa'));
    await fresh.write('attachments', b, Buffer.from('bbbbb'));
    await fresh.write('thumbs', fresh.newKey('webp'), Buffer.from('t'));
    const listed = await collect(fresh.list('attachments'));
    expect(listed.map((o) => o.key).sort()).toEqual([a, b].sort());
    expect(listed.find((o) => o.key === b)?.size).toBe(5);
    expect(Math.abs(Date.now() - (listed[0]?.mtimeMs ?? 0))).toBeLessThan(5 * 60_000);
  });

  it('keeps export scratch files on the local disk', async () => {
    const key = storage.newKey('zip');
    await storage.write('exports', key, Buffer.from('PK'));
    expect((await fsp.readFile(storage.scratchPath(key))).toString()).toBe('PK');
    expect(await storage.exists('exports', key)).toBe(true);
    await storage.remove('exports', key);
    expect(await storage.exists('exports', key)).toBe(false);
  });
});

describe('S3 storage specifics', () => {
  it('fails fast at init when the bucket does not exist', async () => {
    const cfg = await server.newBucket();
    const storage = new S3Storage(
      { ...cfg, bucket: 'no-such-bucket-here' },
      new DiskStorage(await tmpDir()),
    );
    await expect(storage.init()).rejects.toThrow(/Cannot use S3 bucket "no-such-bucket-here"/);
  });

  it('fails fast at init on wrong credentials', async () => {
    const cfg = await server.newBucket();
    const storage = new S3Storage(
      { ...cfg, credentials: { accessKeyId: 'nobody', secretAccessKey: 'wrong-wrong-wrong' } },
      new DiskStorage(await tmpDir()),
    );
    await expect(storage.init()).rejects.toThrow(/Cannot use S3 bucket/);
  });

  it('fails a read cleanly when the server is unreachable', async () => {
    const cfg = await server.newBucket();
    const storage = new S3Storage(
      { ...cfg, endpoint: 'http://127.0.0.1:9' },
      new DiskStorage(await tmpDir()),
    );
    await expect(storage.open('attachments', storage.newKey('bin'))).rejects.toThrow();
  }, 60_000);

  it('puts every object under <prefix><area>/ and two prefixes never see each other', async () => {
    const cfgA = await server.newBucket('one/');
    const scratch = new DiskStorage(await tmpDir());
    const a = new S3Storage(cfgA, scratch);
    const b = new S3Storage({ ...cfgA, keyPrefix: 'two/' }, scratch);
    const key = a.newKey('bin');
    await a.write('attachments', key, Buffer.from('mine'));
    expect(await b.exists('attachments', key)).toBe(false);
    expect(await collect(b.list('attachments'))).toHaveLength(0);

    const raw = new S3Client({
      endpoint: cfgA.endpoint,
      region: cfgA.region,
      forcePathStyle: true,
      credentials: cfgA.credentials,
    });
    const out = await raw.send(new ListObjectsV2Command({ Bucket: cfgA.bucket }));
    expect(out.Contents?.map((o) => o.Key)).toEqual([`one/attachments/${key}`]);
    raw.destroy();
  });

  it('pages a listing past the 1000-object page size', async () => {
    const cfg = await server.newBucket('big/');
    const storage = new S3Storage(cfg, new DiskStorage(await tmpDir()));
    const keys = Array.from({ length: 1010 }, () => storage.newKey('bin'));
    for (let i = 0; i < keys.length; i += 50) {
      await Promise.all(
        keys.slice(i, i + 50).map((key) => storage.write('attachments', key, Buffer.from('x'))),
      );
    }
    const listed = await collect(storage.list('attachments'));
    expect(new Set(listed.map((o) => o.key)).size).toBe(1010);
  }, 120_000);

  it('refuses a key that climbs out of its area', async () => {
    const storage = new S3Storage(await server.newBucket(), new DiskStorage(await tmpDir()));
    await expect(storage.write('attachments', '../x', Buffer.from('x'))).rejects.toThrow(
      /Invalid storage key/,
    );
  });

  it('never exposes the bucket: an anonymous request is refused', async () => {
    const cfg = await server.newBucket();
    const storage = new S3Storage(cfg, new DiskStorage(await tmpDir()));
    const key = storage.newKey('png');
    await storage.write('attachments', key, Buffer.from('private'));
    const res = await fetch(`${cfg.endpoint}/${cfg.bucket}/attachments/${key}`);
    expect(res.status).toBe(403);
  });
});
