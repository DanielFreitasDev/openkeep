import { createHash } from 'node:crypto';
import { pipeline, Transform } from 'node:stream';
import type { Storage } from './storage.js';

/** The two areas that hold durable bytes; `exports` is scratch and `backups` is not migrated. */
export const MIGRATED_AREAS = ['attachments', 'thumbs'] as const;
export type MigratedArea = (typeof MIGRATED_AREAS)[number];

export interface MigrateOptions {
  from: Storage;
  to: Storage;
  /** Count what would be copied; write nothing. */
  dryRun?: boolean;
  /**
   * Also read every object that is already at the destination and compare its SHA-256
   * with the source's. Without it an object of the same size counts as done, which is
   * safe for objects this tool wrote (writes are atomic) but trusts anything else.
   */
  verify?: boolean;
  /** Objects copied at once (default 4). */
  concurrency?: number;
  /** Stop starting new objects once aborted; objects in flight finish. */
  signal?: AbortSignal;
  onEvent?: (event: MigrateEvent) => void;
}

export type MigrateEvent =
  | {
      type: 'copied' | 'skipped' | 'would-copy' | 'missing';
      area: MigratedArea;
      key: string;
      size: number;
    }
  | { type: 'failed'; area: MigratedArea; key: string; error: string };

export interface MigrateReport {
  dryRun: boolean;
  /** Objects found at the source. */
  scanned: number;
  /** Written to the destination and read back to confirm. */
  copied: number;
  /** Already at the destination (same size, and same hash when `verify` is on). */
  skipped: number;
  /** Listed at the source but gone by the time they were read (deleted while migrating). */
  missing: number;
  /** Dry run only: objects that a real run would copy. */
  wouldCopy: number;
  failed: number;
  bytesCopied: number;
  failures: { area: MigratedArea; key: string; error: string }[];
  /** True when the run was stopped by its abort signal before it finished the listing. */
  interrupted: boolean;
}

async function hashOf(stream: NodeJS.ReadableStream): Promise<{ sha256: string; bytes: number }> {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of stream) {
    hash.update(chunk as Buffer);
    bytes += (chunk as Buffer).length;
  }
  return { sha256: hash.digest('hex'), bytes };
}

/** Copy one object and prove the destination holds the same bytes. */
async function copyOne(
  from: Storage,
  to: Storage,
  area: MigratedArea,
  key: string,
): Promise<{ bytes: number } | 'missing'> {
  const source = await from.open(area, key);
  if (!source) return 'missing';
  // The source is hashed as it streams to the destination, so the copy needs one read
  // of it and no memory beyond the stream's own buffers.
  const hash = createHash('sha256');
  let bytes = 0;
  const tap = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      hash.update(chunk);
      bytes += chunk.length;
      cb(null, chunk);
    },
  });
  // `pipeline` tears the source down too when the destination write fails.
  pipeline(source.stream, tap, () => {});
  await to.write(area, key, tap);
  const expected = hash.digest('hex');

  // Read it back from the destination: this is the check that matters, because it
  // exercises what the server will later serve, not what this process believes it sent.
  const stored = await to.open(area, key);
  if (!stored) throw new Error('written object is not readable at the destination');
  const actual = await hashOf(stored.stream);
  if (actual.bytes !== bytes || actual.sha256 !== expected) {
    await to.remove(area, key).catch(() => {});
    throw new Error(
      `verification failed: source ${bytes} bytes ${expected.slice(0, 12)}…, destination ${actual.bytes} bytes ${actual.sha256.slice(0, 12)}…`,
    );
  }
  return { bytes };
}

async function sameAtDestination(
  from: Storage,
  to: Storage,
  area: MigratedArea,
  key: string,
  size: number,
  verify: boolean,
): Promise<boolean> {
  const existing = await to.stat(area, key);
  if (!existing || existing.size !== size) return false;
  if (!verify) return true;
  const [a, b] = await Promise.all([from.open(area, key), to.open(area, key)]);
  if (!a || !b) {
    a?.stream.destroy();
    b?.stream.destroy();
    return false;
  }
  const [ha, hb] = await Promise.all([hashOf(a.stream), hashOf(b.stream)]);
  return ha.sha256 === hb.sha256;
}

/**
 * Copy every object of `from` into `to`, idempotently: an object that is already at the
 * destination is left alone, so a run that was interrupted (a crash, a ^C, a dropped
 * connection) is resumed by running it again. Destination writes are atomic on both
 * drivers, so after an interruption an object is either complete or absent — never
 * half-written — and the same-size check is enough to resume safely.
 *
 * The source is never modified or deleted. Failures are collected per object instead of
 * stopping the run, so one bad object does not hide how many others are fine.
 */
export async function migrateStorage(opts: MigrateOptions): Promise<MigrateReport> {
  const { from, to, dryRun = false, verify = false, signal, onEvent } = opts;
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const report: MigrateReport = {
    dryRun,
    scanned: 0,
    copied: 0,
    skipped: 0,
    missing: 0,
    wouldCopy: 0,
    failed: 0,
    bytesCopied: 0,
    failures: [],
    interrupted: false,
  };

  const handle = async (area: MigratedArea, key: string, size: number) => {
    try {
      if (await sameAtDestination(from, to, area, key, size, verify)) {
        report.skipped++;
        onEvent?.({ type: 'skipped', area, key, size });
        return;
      }
      if (dryRun) {
        report.wouldCopy++;
        report.bytesCopied += size;
        onEvent?.({ type: 'would-copy', area, key, size });
        return;
      }
      const result = await copyOne(from, to, area, key);
      if (result === 'missing') {
        report.missing++;
        onEvent?.({ type: 'missing', area, key, size });
        return;
      }
      report.copied++;
      report.bytesCopied += result.bytes;
      onEvent?.({ type: 'copied', area, key, size: result.bytes });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      report.failed++;
      report.failures.push({ area, key, error });
      onEvent?.({ type: 'failed', area, key, error });
    }
  };

  const inFlight = new Set<Promise<void>>();
  for (const area of MIGRATED_AREAS) {
    for await (const obj of from.list(area)) {
      if (signal?.aborted) {
        report.interrupted = true;
        break;
      }
      report.scanned++;
      const task = handle(area, obj.key, obj.size).finally(() => inFlight.delete(task));
      inFlight.add(task);
      if (inFlight.size >= concurrency) await Promise.race(inFlight);
    }
    if (report.interrupted) break;
  }
  await Promise.all(inFlight);
  return report;
}
