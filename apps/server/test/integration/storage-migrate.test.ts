import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Storage, StorageArea } from '../../src/lib/storage.js';
import { DiskStorage } from '../../src/lib/storage-disk.js';
import { migrateStorage } from '../../src/lib/storage-migrate.js';
import { S3Storage } from '../../src/lib/storage-s3.js';
import { collect } from '../helpers.js';
import { type S3TestServer, s3Env, startS3Server } from '../s3-server.js';

const run = promisify(execFile);
const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

let server: S3TestServer;
const tmpDirs: string[] = [];

beforeAll(async () => {
  server = await startS3Server();
}, 300_000);
afterAll(async () => {
  await server.stop();
  await Promise.all(tmpDirs.map((d) => fsp.rm(d, { recursive: true, force: true })));
});

async function disk(): Promise<DiskStorage> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'openkeep-migrate-'));
  tmpDirs.push(dir);
  const storage = new DiskStorage(dir);
  await storage.init();
  return storage;
}
async function bucket(prefix = ''): Promise<S3Storage> {
  const storage = new S3Storage(await server.newBucket(prefix), await disk());
  await storage.init();
  return storage;
}

const sha = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');
async function bytesOf(storage: Storage, area: StorageArea, key: string): Promise<Buffer> {
  const object = await storage.open(area, key);
  const chunks: Buffer[] = [];
  for await (const chunk of object!.stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** A library of attachments and thumbnails, the biggest one past the 8 MiB multipart size. */
async function seed(storage: Storage) {
  const objects: { area: 'attachments' | 'thumbs'; key: string; data: Buffer }[] = [];
  const sizes = [1, 700, 40_000, 3 * 1024 * 1024, 9 * 1024 * 1024 + 17];
  for (const [i, size] of sizes.entries()) {
    const key = storage.newKey('bin');
    const data = randomBytes(size);
    await storage.write('attachments', key, data);
    objects.push({ area: 'attachments', key, data });
    if (i % 2 === 0) {
      const thumbKey = storage.newKey('webp');
      const thumb = randomBytes(300 + i);
      await storage.write('thumbs', thumbKey, thumb);
      objects.push({ area: 'thumbs', key: thumbKey, data: thumb });
    }
  }
  return objects;
}

async function expectAllThere(
  storage: Storage,
  objects: { area: 'attachments' | 'thumbs'; key: string; data: Buffer }[],
) {
  for (const o of objects) {
    expect(sha(await bytesOf(storage, o.area, o.key)), `${o.area}/${o.key}`).toBe(sha(o.data));
  }
}

/** A storage that counts and can sabotage what is written through it. */
class Probe implements Storage {
  writes: string[] = [];
  failWriteOf: string | null = null;
  truncateWriteOf: string | null = null;
  constructor(private readonly inner: Storage) {}
  get driver() {
    return this.inner.driver;
  }
  init = () => this.inner.init();
  newKey = (ext?: string) => this.inner.newKey(ext);
  scratchPath = (key: string) => this.inner.scratchPath(key);
  async write(area: StorageArea, key: string, data: Buffer | Readable) {
    this.writes.push(`${area}/${key}`);
    if (key === this.failWriteOf) {
      if (!Buffer.isBuffer(data)) data.destroy();
      throw new Error('destination went away');
    }
    if (key === this.truncateWriteOf && !Buffer.isBuffer(data)) {
      // A "successful" write that stored too little: only a read-back catches it.
      const chunks: Buffer[] = [];
      for await (const c of data) chunks.push(c as Buffer);
      return this.inner.write(area, key, Buffer.concat(chunks).subarray(0, 10));
    }
    return this.inner.write(area, key, data);
  }
  open = (a: StorageArea, k: string) => this.inner.open(a, k);
  stat = (a: StorageArea, k: string) => this.inner.stat(a, k);
  exists = (a: StorageArea, k: string) => this.inner.exists(a, k);
  copy = (a: StorageArea, f: string, t: string) => this.inner.copy(a, f, t);
  remove = (a: StorageArea, k: string) => this.inner.remove(a, k);
  list = (a: StorageArea, p?: string) => this.inner.list(a, p);
}

describe('storage:migrate', () => {
  it('copies disk → S3 with verification, and S3 → disk back again', async () => {
    const source = await disk();
    const objects = await seed(source);
    const target = await bucket('migrated/');

    const report = await migrateStorage({ from: source, to: target, concurrency: 3 });
    expect(report).toMatchObject({
      scanned: objects.length,
      copied: objects.length,
      skipped: 0,
      failed: 0,
      interrupted: false,
    });
    expect(report.bytesCopied).toBe(objects.reduce((n, o) => n + o.data.length, 0));
    await expectAllThere(target, objects);
    // The source is untouched.
    await expectAllThere(source, objects);

    const back = await disk();
    const reverse = await migrateStorage({ from: target, to: back });
    expect(reverse).toMatchObject({ copied: objects.length, failed: 0 });
    await expectAllThere(back, objects);
  }, 120_000);

  it('a dry run reports the work and writes nothing', async () => {
    const source = await disk();
    const objects = await seed(source);
    const target = new Probe(await bucket());
    const report = await migrateStorage({ from: source, to: target, dryRun: true });
    expect(report).toMatchObject({
      dryRun: true,
      scanned: objects.length,
      wouldCopy: objects.length,
      copied: 0,
    });
    expect(target.writes).toEqual([]);
    expect(await collect(target.list('attachments'))).toHaveLength(0);
  }, 60_000);

  it('is idempotent: a second run skips everything and writes nothing', async () => {
    const source = await disk();
    const objects = await seed(source);
    const target = new Probe(await bucket());
    await migrateStorage({ from: source, to: target });
    target.writes = [];
    const again = await migrateStorage({ from: source, to: target });
    expect(again).toMatchObject({
      scanned: objects.length,
      skipped: objects.length,
      copied: 0,
      failed: 0,
    });
    expect(target.writes).toEqual([]);
  }, 120_000);

  it('replaces a destination object of the wrong size, and --verify catches same-size corruption', async () => {
    const source = await disk();
    const objects = await seed(source);
    const target = await bucket();
    await migrateStorage({ from: source, to: target });

    const [wrongSize, flipped] = objects.filter(
      (o) => o.area === 'attachments' && o.data.length > 600,
    );
    await target.write('attachments', wrongSize!.key, Buffer.from('short'));
    const corrupted = Buffer.from(flipped!.data);
    corrupted[0] = (corrupted[0]! + 1) % 256;
    await target.write('attachments', flipped!.key, corrupted);

    // By size alone the corrupted one looks done; the wrong-sized one is replaced.
    const quick = await migrateStorage({ from: source, to: target });
    expect(quick).toMatchObject({ copied: 1, failed: 0 });
    expect(sha(await bytesOf(target, 'attachments', flipped!.key))).toBe(sha(corrupted));

    const careful = await migrateStorage({ from: source, to: target, verify: true });
    expect(careful).toMatchObject({ copied: 1, failed: 0 });
    await expectAllThere(target, objects);
  }, 180_000);

  it('resumes after an interruption: only what was left is copied', async () => {
    const source = await disk();
    const objects = await seed(source);
    const target = await bucket();

    const abort = new AbortController();
    let done = 0;
    const first = await migrateStorage({
      from: source,
      to: target,
      concurrency: 1,
      signal: abort.signal,
      onEvent: (e) => {
        if (e.type === 'copied' && ++done === 3) abort.abort();
      },
    });
    expect(first.interrupted).toBe(true);
    expect(first.copied).toBeGreaterThanOrEqual(3);
    expect(first.copied).toBeLessThan(objects.length);

    const second = await migrateStorage({ from: source, to: target });
    expect(second).toMatchObject({
      skipped: first.copied,
      copied: objects.length - first.copied,
      failed: 0,
    });
    await expectAllThere(target, objects);
  }, 180_000);

  it('survives a source that dies mid-object and a destination that drops one write', async () => {
    const source = await disk();
    const objects = await seed(source);
    const big = objects.find((o) => o.data.length > 9_000_000)!;
    const target = new Probe(await bucket());

    // The source stream of the big object errors after a few chunks.
    const flaky = Object.create(source) as DiskStorage;
    flaky.open = async (area, key) => {
      const real = await source.open(area, key);
      if (!real || key !== big.key) return real;
      real.stream.destroy();
      async function* dying() {
        yield big.data.subarray(0, 1024 * 1024);
        throw new Error('connection reset');
      }
      return { stream: Readable.from(dying()), size: real.size };
    };
    const small = objects.find((o) => o.area === 'thumbs')!;
    target.failWriteOf = small.key;

    const broken = await migrateStorage({ from: flaky, to: target });
    expect(broken.failed).toBe(2);
    expect(broken.failures.map((f) => f.key).sort()).toEqual([big.key, small.key].sort());
    // Nothing partial is left under either failed key.
    expect(await target.exists('attachments', big.key)).toBe(false);
    expect(await target.exists('thumbs', small.key)).toBe(false);

    target.failWriteOf = null;
    const healed = await migrateStorage({ from: source, to: target });
    expect(healed).toMatchObject({ copied: 2, failed: 0, skipped: objects.length - 2 });
    await expectAllThere(target, objects);
  }, 180_000);

  it('removes and reports an object that does not read back identically', async () => {
    const source = await disk();
    const objects = await seed(source);
    const target = new Probe(await bucket());
    const victim = objects.find((o) => o.area === 'attachments' && o.data.length > 30_000)!;
    target.truncateWriteOf = victim.key;
    const report = await migrateStorage({ from: source, to: target });
    expect(report.failed).toBe(1);
    expect(report.failures[0]?.error).toMatch(/verification failed/);
    expect(await target.exists('attachments', victim.key)).toBe(false);
  }, 120_000);

  it('counts an object deleted while migrating as vanished, not as a failure', async () => {
    const source = await disk();
    const objects = await seed(source);
    const target = await bucket();
    const gone = objects[0]!;
    const racing = Object.create(source) as DiskStorage;
    racing.open = async (area, key) => {
      if (key === gone.key) await source.remove(area, key);
      return source.open(area, key);
    };
    const report = await migrateStorage({ from: racing, to: target });
    expect(report).toMatchObject({ missing: 1, failed: 0, copied: objects.length - 1 });
  }, 120_000);

  it('runs as a CLI: bad usage exits 2, a real run copies and exits 0', async () => {
    const source = await disk();
    const objects = await seed(source);
    const cfg = await server.newBucket('cli/');
    const env = {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://unused:unused@127.0.0.1:1/unused',
      BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret-!!',
      APP_URL: 'http://localhost:5173',
      STORAGE_DIR: path.resolve(source.pathFor('attachments', 'x'), '../..'),
      ...s3Env(cfg, 'disk'),
    };
    const cli = (...args: string[]) =>
      run(process.execPath, ['--import', 'tsx', 'src/cli/storage-migrate.ts', ...args], {
        cwd: serverDir,
        env,
      });

    await expect(cli('--from', 'disk', '--to', 'disk')).rejects.toMatchObject({ code: 2 });
    await expect(cli('--from', 'disk')).rejects.toMatchObject({ code: 2 });

    const dry = await cli('--from', 'disk', '--to', 's3', '--dry-run');
    expect(dry.stdout).toContain(`${objects.length} would be copied`);

    const real = await cli('--from', 'disk', '--to', 's3', '--concurrency', '2');
    expect(real.stdout).toContain(`${objects.length} copied`);
    const target = new S3Storage(cfg, await disk());
    await expectAllThere(target, objects);

    const again = await cli('--from', 'disk', '--to', 's3');
    expect(again.stdout).toContain(`${objects.length} already there`);
  }, 240_000);
});
