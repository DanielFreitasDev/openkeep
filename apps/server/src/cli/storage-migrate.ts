import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadConfig, loadDotenv } from '../config.js';
import type { Storage } from '../lib/storage.js';
import { DiskStorage } from '../lib/storage-disk.js';
import { migrateStorage } from '../lib/storage-migrate.js';
import { S3Storage } from '../lib/storage-s3.js';

const USAGE = `Copy attachment objects between the disk and S3 storage drivers.

  storage:migrate --from <disk|s3> --to <disk|s3> [--dry-run] [--verify] [--concurrency N]

  --from, --to     The two drivers, configured by the usual environment (STORAGE_DIR for
                   disk; S3_BUCKET, S3_ENDPOINT, … for s3). They must differ.
  --dry-run        List what would be copied; write nothing.
  --verify         Also hash objects already at the destination instead of trusting their size.
  --concurrency N  Objects copied at once (default 4).

The source is never modified. Run it again after an interruption: objects already at the
destination are skipped. Exit code: 0 all done, 1 some objects failed, 2 bad usage.
`;

type Driver = 'disk' | 's3';

async function build(driver: Driver, config: ReturnType<typeof loadConfig>): Promise<Storage> {
  const disk = new DiskStorage(config.storageDirAbs);
  if (driver === 'disk') {
    await disk.init();
    return disk;
  }
  if (!config.s3) throw new Error('The s3 driver needs S3_BUCKET (and usually S3_ENDPOINT)');
  const s3 = new S3Storage(config.s3, disk);
  await s3.init();
  return s3;
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      from: { type: 'string' },
      to: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      verify: { type: 'boolean', default: false },
      concurrency: { type: 'string', default: '4' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const isDriver = (v: string | undefined): v is Driver => v === 'disk' || v === 's3';
  const concurrency = Number(values.concurrency);
  if (
    values.help ||
    !isDriver(values.from) ||
    !isDriver(values.to) ||
    values.from === values.to ||
    !Number.isInteger(concurrency) ||
    concurrency < 1 ||
    concurrency > 64
  ) {
    console.error(USAGE);
    return values.help ? 0 : 2;
  }

  loadDotenv();
  const config = loadConfig();
  const from = await build(values.from, config);
  const to = await build(values.to, config);

  const abort = new AbortController();
  process.once('SIGINT', () => {
    console.warn('Interrupted: finishing the objects in flight. Run again to resume.');
    abort.abort();
  });

  console.info(
    `${values['dry-run'] ? 'Dry run: ' : ''}copying attachments and thumbnails from ${values.from} to ${values.to}`,
  );
  const report = await migrateStorage({
    from,
    to,
    dryRun: values['dry-run'],
    verify: values.verify,
    concurrency,
    signal: abort.signal,
    onEvent: (e) => {
      if (e.type === 'failed') console.error(`FAILED ${e.area}/${e.key}: ${e.error}`);
      else if (e.type === 'copied' || e.type === 'would-copy') {
        console.info(
          `${e.type === 'copied' ? 'copied' : 'would copy'} ${e.area}/${e.key} (${e.size} bytes)`,
        );
      }
    },
  });
  for (const storage of [from, to]) if (storage instanceof S3Storage) storage.destroy();

  console.info(
    `${report.scanned} objects at the source: ${report.copied} copied, ${report.skipped} already there, ` +
      `${report.missing} vanished, ${report.wouldCopy} would be copied, ${report.failed} failed ` +
      `(${report.bytesCopied} bytes ${report.dryRun ? 'to copy' : 'copied'}).`,
  );
  if (report.interrupted) console.warn('The run was interrupted before it finished: run it again.');
  return report.failed > 0 || report.interrupted ? 1 : 0;
}

// `pnpm --filter @openkeep/server storage:migrate …` (tsx) or `node dist/storage-migrate.js …`.
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    process.exitCode = await main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}
