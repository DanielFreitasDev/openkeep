import type { FastifyBaseLogger } from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testConfig } from '../../test/helpers.js';
import type { Db } from '../db/client.js';
import type { Storage } from '../lib/storage.js';

const purgeExpiredTrash = vi.fn(async () => 0);
const runScheduledBackup = vi.fn(async () => ({ users: 0, written: 0, failed: 0, removed: 0 }));
vi.mock('../modules/notes/service.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  purgeExpiredTrash: (...args: unknown[]) => purgeExpiredTrash(...(args as [])),
}));
vi.mock('../modules/backup/service.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runScheduledBackup: (...args: unknown[]) => runScheduledBackup(...(args as [])),
}));

const { registerJobs } = await import('./index.js');
type Boss = Parameters<typeof registerJobs>[0];

/** A pg-boss stand-in that records the wiring and hands back the workers. */
function fakeBoss() {
  const queues = new Map<string, unknown>();
  const schedules = new Map<string, string>();
  const workers = new Map<string, (jobs: unknown[]) => Promise<unknown>>();
  const boss = {
    createQueue: async (name: string, options?: unknown) => {
      queues.set(name, options ?? {});
    },
    schedule: async (name: string, cron: string) => {
      schedules.set(name, cron);
    },
    work: async (name: string, handler: (jobs: unknown[]) => Promise<unknown>) => {
      workers.set(name, handler);
      return name;
    },
    send: async () => null,
  };
  return { boss: boss as unknown as Boss, queues, schedules, workers };
}

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as FastifyBaseLogger;
const db = {} as Db;
const storage = {} as Storage;

describe('job wiring', () => {
  beforeEach(() => {
    purgeExpiredTrash.mockClear();
    runScheduledBackup.mockClear();
  });

  it('purges the trash hourly with the configured retention (RD44)', async () => {
    const { boss, schedules, workers } = fakeBoss();
    await registerJobs(boss, testConfig({ TRASH_RETENTION_DAYS: '30' }), db, log, storage);
    expect(schedules.get('purge-trash')).toBe('0 * * * *');
    await workers.get('purge-trash')?.([]);
    expect(purgeExpiredTrash).toHaveBeenCalledWith(db, expect.any(Date), storage, 30);
  });

  it('retries webhook deliveries five times, backing off to an hour at most (RD41)', async () => {
    const { boss, queues } = fakeBoss();
    await registerJobs(boss, testConfig(), db, log, storage);
    expect(queues.get('webhook-deliver')).toMatchObject({
      retryLimit: 5,
      retryBackoff: true,
      retryDelayMax: 3600,
    });
  });

  it('registers the scheduled backup only when BACKUP_CRON is set, with its options (RD45)', async () => {
    const off = fakeBoss();
    await registerJobs(off.boss, testConfig(), db, log, storage);
    expect(off.queues.has('scheduled-backup')).toBe(false);
    expect(off.schedules.has('scheduled-backup')).toBe(false);

    const on = fakeBoss();
    const config = testConfig({ BACKUP_CRON: '0 4 * * *', BACKUP_KEEP: '3' });
    await registerJobs(on.boss, config, db, log, storage);
    expect(on.schedules.get('scheduled-backup')).toBe('0 4 * * *');
    await on.workers.get('scheduled-backup')?.([]);
    expect(runScheduledBackup).toHaveBeenCalledWith(db, storage, {
      dir: config.backupDirAbs,
      keep: 3,
      target: 'dir',
    });
  });
});
