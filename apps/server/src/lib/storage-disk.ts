import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ByteRange } from './byte-range.js';
import {
  type ListedObject,
  newStorageKey,
  type Storage,
  type StorageArea,
  type StoredObject,
} from './storage-types.js';

const DISK_AREAS = ['attachments', 'thumbs', 'exports'] as const;

function notFound(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

/** Flat-file storage under STORAGE_DIR with opaque UUID keys (the default driver). */
export class DiskStorage implements Storage {
  readonly driver = 'disk' as const;

  constructor(private readonly rootDir: string) {}

  async init(): Promise<void> {
    for (const area of DISK_AREAS) {
      await fsp.mkdir(path.join(this.rootDir, area), { recursive: true });
    }
  }

  newKey(ext?: string): string {
    return newStorageKey(ext);
  }

  pathFor(area: StorageArea, key: string): string {
    if (area === 'backups') throw new Error('The disk driver keeps backups in BACKUP_DIR');
    // Keys are server-generated UUIDs; the basename call is a hard backstop.
    return path.join(this.rootDir, area, path.basename(key));
  }

  scratchPath(key: string): string {
    return this.pathFor('exports', key);
  }

  /**
   * Written beside the target and renamed into place, so a crash or a failed stream
   * never leaves a half-written object under a real key. A stray `.part` is simply an
   * unknown file to the reconcile job, which removes it once it is a day old.
   */
  async write(area: StorageArea, key: string, data: Buffer | Readable): Promise<void> {
    const target = this.pathFor(area, key);
    const part = `${target}.${randomUUID().slice(0, 8)}.part`;
    try {
      if (Buffer.isBuffer(data)) await fsp.writeFile(part, data);
      else await pipeline(data, fs.createWriteStream(part));
      await fsp.rename(part, target);
    } catch (err) {
      await fsp.rm(part, { force: true }).catch(() => {});
      throw err;
    }
  }

  async copy(area: StorageArea, fromKey: string, toKey: string): Promise<boolean> {
    const from = this.pathFor(area, fromKey);
    const to = this.pathFor(area, toKey);
    const part = `${to}.${randomUUID().slice(0, 8)}.part`;
    try {
      await fsp.copyFile(from, part);
      await fsp.rename(part, to);
      return true;
    } catch (err) {
      await fsp.rm(part, { force: true }).catch(() => {});
      if (notFound(err)) return false;
      throw err;
    }
  }

  async open(area: StorageArea, key: string, range?: ByteRange): Promise<StoredObject | null> {
    let handle: fsp.FileHandle;
    try {
      handle = await fsp.open(this.pathFor(area, key), 'r');
    } catch (err) {
      if (notFound(err)) return null;
      throw err;
    }
    try {
      const st = await handle.stat();
      if (!st.isFile()) {
        await handle.close();
        return null;
      }
      return {
        stream: handle.createReadStream(range),
        size: range ? range.end - range.start + 1 : st.size,
      };
    } catch (err) {
      await handle.close().catch(() => {});
      throw err;
    }
  }

  async stat(area: StorageArea, key: string): Promise<{ size: number } | null> {
    try {
      const st = await fsp.stat(this.pathFor(area, key));
      return st.isFile() ? { size: st.size } : null;
    } catch (err) {
      if (notFound(err)) return null;
      throw err;
    }
  }

  async exists(area: StorageArea, key: string): Promise<boolean> {
    return (await this.stat(area, key)) !== null;
  }

  async remove(area: StorageArea, key: string): Promise<void> {
    await fsp.rm(this.pathFor(area, key), { force: true });
  }

  /** All files in an area with mtimes — used by the storage reconcile job. */
  async *list(area: StorageArea, prefix = ''): AsyncIterable<ListedObject> {
    const dir = path.dirname(this.pathFor(area, 'x'));
    const names = await fsp.readdir(dir).catch(() => [] as string[]);
    for (const name of names) {
      if (!name.startsWith(prefix)) continue;
      const st = await fsp.stat(path.join(dir, name)).catch(() => null);
      if (st?.isFile()) yield { key: name, mtimeMs: st.mtimeMs, size: st.size };
    }
  }
}
