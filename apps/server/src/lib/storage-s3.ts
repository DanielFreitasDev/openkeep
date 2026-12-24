import { Readable } from 'node:stream';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import type { S3Config } from '../config.js';
import type { ByteRange } from './byte-range.js';
import type { DiskStorage } from './storage-disk.js';
import {
  type ListedObject,
  newStorageKey,
  type Storage,
  type StorageArea,
  type StoredObject,
} from './storage-types.js';

/** Largest part count S3 allows is 10 000; 8 MiB parts cover objects up to ~80 GB. */
const PART_SIZE = 8 * 1024 * 1024;

/** SDK error names that mean "there is no such object" (S3 says NoSuchKey, HEAD says NotFound). */
function isMissing(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } } | undefined;
  return e?.name === 'NoSuchKey' || e?.name === 'NotFound' || e?.$metadata?.httpStatusCode === 404;
}

/**
 * Attachments and thumbnails in an S3-compatible bucket.
 *
 * Objects are named `<prefix><area>/<key>`. The bucket stays private: bytes only ever
 * leave through this API, after the same authorization the disk driver sits behind, so
 * no pre-signed or public URL is ever produced. Reads are streamed from the response
 * body and large writes go up as multipart, so no object is held in memory whole.
 * The `exports` area is scratch space for the import and export zips and stays on disk.
 */
export class S3Storage implements Storage {
  readonly driver = 's3' as const;
  private readonly client: S3Client;

  constructor(
    private readonly cfg: S3Config,
    private readonly scratch: DiskStorage,
  ) {
    this.client = new S3Client({
      region: cfg.region,
      ...(cfg.endpoint ? { endpoint: cfg.endpoint } : {}),
      ...(cfg.credentials ? { credentials: cfg.credentials } : {}),
      forcePathStyle: cfg.forcePathStyle,
      // The SDK's default CRC32 trailers are rejected by older S3-compatible servers;
      // checksums are sent only where an operation demands them.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      maxAttempts: 3,
      // Client-side limits, as on every other connection this server opens: a dead
      // network must fail the request, not hang it. `requestTimeout` is the idle time
      // on the socket, so a slow but flowing download is not cut.
      requestHandler: { connectionTimeout: 10_000, requestTimeout: 60_000 },
    });
  }

  async init(): Promise<void> {
    await this.scratch.init();
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.cfg.bucket }));
    } catch (err) {
      const e = err as { name?: string; message?: string };
      throw new Error(
        `Cannot use S3 bucket "${this.cfg.bucket}"${this.cfg.endpoint ? ` at ${this.cfg.endpoint}` : ''}: ${e.name ?? 'error'}${e.message ? ` — ${e.message}` : ''}. ` +
          'Create the bucket and check S3_ENDPOINT, S3_REGION and the credentials.',
        { cause: err },
      );
    }
  }

  newKey(ext?: string): string {
    return newStorageKey(ext);
  }

  scratchPath(key: string): string {
    return this.scratch.scratchPath(key);
  }

  private objectKey(area: StorageArea, key: string): string {
    // Keys are server-generated; the checks keep a stray one from escaping its area.
    if (key.includes('..') || key.startsWith('/')) throw new Error(`Invalid storage key: ${key}`);
    const name = area === 'backups' ? key : key.replaceAll('/', '');
    return `${this.cfg.keyPrefix}${area}/${name}`;
  }

  /** A write here is `PUT` for a Buffer and a multipart upload for a stream. */
  async write(area: StorageArea, key: string, data: Buffer | Readable): Promise<void> {
    if (area === 'exports') return this.scratch.write(area, key, data);
    const Key = this.objectKey(area, key);
    if (Buffer.isBuffer(data)) {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.cfg.bucket,
          Key,
          Body: data,
          ContentLength: data.length,
        }),
      );
      return;
    }
    const upload = new Upload({
      client: this.client,
      params: { Bucket: this.cfg.bucket, Key, Body: data },
      partSize: PART_SIZE,
      queueSize: 2,
      // A failed upload aborts its multipart session instead of leaving billable parts.
      leavePartsOnError: false,
    });
    try {
      await upload.done();
    } catch (err) {
      data.destroy();
      throw err;
    }
  }

  async copy(area: StorageArea, fromKey: string, toKey: string): Promise<boolean> {
    if (area === 'exports') return this.scratch.copy(area, fromKey, toKey);
    try {
      await this.client.send(
        new CopyObjectCommand({
          Bucket: this.cfg.bucket,
          // Path-style on purpose: the value is URL-encoded by the caller, as the API requires.
          CopySource: `${this.cfg.bucket}/${encodeURIComponent(this.objectKey(area, fromKey)).replaceAll('%2F', '/')}`,
          Key: this.objectKey(area, toKey),
        }),
      );
      return true;
    } catch (err) {
      if (isMissing(err)) return false;
      throw err;
    }
  }

  async open(area: StorageArea, key: string, range?: ByteRange): Promise<StoredObject | null> {
    if (area === 'exports') return this.scratch.open(area, key, range);
    try {
      const out = await this.client.send(
        new GetObjectCommand({
          Bucket: this.cfg.bucket,
          Key: this.objectKey(area, key),
          Range: range && `bytes=${range.start}-${range.end}`,
        }),
      );
      if (!(out.Body instanceof Readable)) throw new Error('S3 returned no readable body');
      return { stream: out.Body, size: out.ContentLength ?? 0 };
    } catch (err) {
      if (isMissing(err)) return null;
      throw err;
    }
  }

  async stat(area: StorageArea, key: string): Promise<{ size: number } | null> {
    if (area === 'exports') return this.scratch.stat(area, key);
    try {
      const out = await this.client.send(
        new HeadObjectCommand({ Bucket: this.cfg.bucket, Key: this.objectKey(area, key) }),
      );
      return { size: out.ContentLength ?? 0 };
    } catch (err) {
      if (isMissing(err)) return null;
      throw err;
    }
  }

  async exists(area: StorageArea, key: string): Promise<boolean> {
    return (await this.stat(area, key)) !== null;
  }

  async remove(area: StorageArea, key: string): Promise<void> {
    if (area === 'exports') return this.scratch.remove(area, key);
    // S3 answers 204 whether or not the key existed.
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: this.objectKey(area, key) }),
    );
  }

  async *list(area: StorageArea, prefix = ''): AsyncIterable<ListedObject> {
    if (area === 'exports') {
      yield* this.scratch.list(area, prefix);
      return;
    }
    const base = this.objectKey(area, '');
    let token: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.cfg.bucket,
          Prefix: `${base}${prefix}`,
          ContinuationToken: token,
        }),
      );
      for (const obj of page.Contents ?? []) {
        if (!obj.Key || obj.Key.length <= base.length) continue;
        yield {
          key: obj.Key.slice(base.length),
          mtimeMs: obj.LastModified?.getTime() ?? 0,
          size: obj.Size ?? 0,
        };
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }

  /** Release sockets (tests and the migration CLI; the server just exits). */
  destroy(): void {
    this.client.destroy();
  }
}
