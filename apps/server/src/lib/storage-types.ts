import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { ByteRange } from './byte-range.js';

/**
 * Where bytes live. `attachments` and `thumbs` are the durable objects; `exports` holds
 * the zips of an import (uploaded, then read back with random access) and of an export
 * (built, then downloaded) — scratch files that live a day at most, so on every driver
 * they stay on the local disk under STORAGE_DIR. `backups` exists only on the S3 driver
 * (BACKUP_TARGET=bucket) and may use `/` inside a key; every other key is a flat UUID.
 */
export type StorageArea = 'attachments' | 'thumbs' | 'exports' | 'backups';

/** An object opened for reading: the bytes as a stream, and how many there are. */
export interface StoredObject {
  stream: Readable;
  size: number;
}

export interface ListedObject {
  key: string;
  mtimeMs: number;
  size: number;
}

/**
 * The contract both drivers keep. Every route reads and writes through it, so the
 * authorization in front of the bytes (assertNoteAccess, share tokens) is the same on
 * disk and on S3 — a bucket is never exposed, only this API is.
 */
export interface Storage {
  readonly driver: 'disk' | 's3';
  /** Prepare the backend and fail loudly if it is unusable (missing bucket, bad keys). */
  init(): Promise<void>;
  /** A fresh opaque key (`<uuid>.<ext>`); callers never choose a key. */
  newKey(ext?: string): string;
  /**
   * Store the bytes under `key`, replacing any object there. All-or-nothing: a reader
   * never sees a partial object, and a failed stream leaves nothing behind. A Buffer is
   * for the small payloads the upload pipeline has already inspected; anything big is
   * passed as a stream and is never held in memory whole.
   */
  write(area: StorageArea, key: string, data: Buffer | Readable): Promise<void>;
  /**
   * The object as a stream with its size, or null when it does not exist. With a
   * `range`, which must lie inside the object, only that part: `size` is then the part's.
   */
  open(area: StorageArea, key: string, range?: ByteRange): Promise<StoredObject | null>;
  /** The size in bytes, or null when the object does not exist. */
  stat(area: StorageArea, key: string): Promise<{ size: number } | null>;
  exists(area: StorageArea, key: string): Promise<boolean>;
  /**
   * Duplicate an object under a new key without routing its bytes through this
   * process where the backend can do it itself (S3 `CopyObject`). False when the
   * source does not exist.
   */
  copy(area: StorageArea, fromKey: string, toKey: string): Promise<boolean>;
  /** Idempotent: removing what is not there is not an error. */
  remove(area: StorageArea, key: string): Promise<void>;
  /** Every object in an area (optionally under a key prefix), paged lazily. */
  list(area: StorageArea, prefix?: string): AsyncIterable<ListedObject>;
  /** The local path of an `exports` scratch file (import upload, export build). */
  scratchPath(key: string): string;
}

export function newStorageKey(ext = 'bin'): string {
  return `${randomUUID()}.${ext.replace(/[^a-z0-9]/gi, '')}`;
}
