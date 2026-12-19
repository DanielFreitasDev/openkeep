import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FullNote } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import yauzl from 'yauzl';
import { user as usersTable } from '../../src/db/schema/auth.js';
import { backupStamp, runScheduledBackup } from '../../src/modules/backup/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/**
 * Lets one test make the export of ONE account fail the way a full disk does:
 * after the archive has been started. Everything else runs the real export.
 */
const failing = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock('../../src/modules/import-export/service.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/modules/import-export/service.js')>();
  return {
    ...real,
    writeExportZip: async (...args: Parameters<typeof real.writeExportZip>) => {
      const [, , userId, dest] = args;
      if (userId === failing.userId) {
        const { writeFile } = await import('node:fs/promises');
        await writeFile(dest, 'half an archive');
        throw new Error('no space left on device');
      }
      return real.writeExportZip(...args);
    },
  };
});

/** Entry names inside a zip, so the archive can be checked without unpacking. */
function zipEntries(file: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const names: string[] = [];
    yauzl.open(file, { lazyEntries: true }, (err, zip) => {
      if (err || !zip) return reject(err ?? new Error('cannot open zip'));
      zip.on('entry', (entry: yauzl.Entry) => {
        names.push(entry.fileName);
        zip.readEntry();
      });
      zip.on('end', () => resolve(names));
      zip.on('error', reject);
      zip.readEntry();
    });
  });
}

describe('scheduled backup', () => {
  let t: TestApp;
  let mine: string;
  let dir: string;

  beforeAll(async () => {
    t = await createTestApp();
    mine = await t.signUp('backup-owner@example.com', 'Owner');
    await t.signUp('backup-other@example.com', 'Other');
    dir = path.join(os.tmpdir(), `openkeep-backup-${randomUUID()}`);
  });
  afterAll(async () => {
    await t.close();
    await fsp.rm(dir, { recursive: true, force: true });
  });

  const run = (now: Date, keep = 2) => runScheduledBackup(t.db, t.storage, { dir, keep, now });
  const listDirs = async () => (await fsp.readdir(dir)).sort();
  const listFiles = async (userDir: string) => (await fsp.readdir(path.join(dir, userDir))).sort();

  it('writes one archive per account, holding the same export the user can download', async () => {
    const created = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: mine },
      payload: { title: 'Backed up', bodyHtml: '<p>hello</p>' },
    });
    expect(created.statusCode).toBe(201);
    const note = created.json() as FullNote;

    const result = await run(new Date('2026-07-29T03:00:00Z'));
    expect(result).toMatchObject({ users: 2, written: 2, failed: 0, removed: 0 });

    const userDirs = await listDirs();
    expect(userDirs).toHaveLength(2);

    // The account that owns the note must have it in its archive, in both the
    // exact (notes.json) and the human-readable (markdown/) form.
    let found = false;
    for (const userDir of userDirs) {
      const files = await listFiles(userDir);
      expect(files).toEqual(['openkeep-20260729T030000Z.zip']);
      const entries = await zipEntries(path.join(dir, userDir, files[0] as string));
      expect(entries).toContain('notes.json');
      expect(entries).toContain('manifest.json');
      if (entries.includes(`markdown/Backed up-${note.id.slice(0, 8)}.md`)) found = true;
    }
    expect(found).toBe(true);
  });

  it('rotates to the newest N and leaves no half-written file behind', async () => {
    await run(new Date('2026-07-30T03:00:00Z'));
    const third = await run(new Date('2026-07-31T03:00:00Z'));
    expect(third.removed).toBe(2); // one per account

    for (const userDir of await listDirs()) {
      expect(await listFiles(userDir)).toEqual([
        'openkeep-20260730T030000Z.zip',
        'openkeep-20260731T030000Z.zip',
      ]);
    }
  });

  it("sweeps a vanished account's archives and nothing the operator put there", async () => {
    const ghost = path.join(dir, 'account-that-was-deleted');
    await fsp.mkdir(ghost, { recursive: true });
    await fsp.writeFile(path.join(ghost, 'openkeep-20260701T030000Z.zip'), 'old notes');
    await fsp.writeFile(path.join(dir, 'README.txt'), 'operator notes');
    const parked = path.join(dir, 'operator-folder');
    await fsp.mkdir(parked);
    await fsp.writeFile(path.join(parked, 'keep-me.txt'), 'mine');

    const result = await run(new Date('2026-08-01T03:00:00Z'));
    expect(result.removed).toBe(3); // one rotated per account + the ghost's archive
    const left = await listDirs();
    expect(left).not.toContain('account-that-was-deleted');
    expect(left).toContain('README.txt');
    expect(await fsp.readdir(parked)).toEqual(['keep-me.txt']);
  });

  it('stamps file names so that string order is chronological order', () => {
    expect(backupStamp(new Date('2026-07-31T03:05:09.999Z'))).toBe('20260731T030509Z');
    expect(
      backupStamp(new Date('2026-01-02T00:00:00Z')) < backupStamp(new Date('2026-10-02T00:00:00Z')),
    ).toBe(true);
  });
});

describe('scheduled backup when an account fails', () => {
  let t: TestApp;
  let dir: string;
  const ids: Record<'a' | 'b' | 'c', string> = { a: '', b: '', c: '' };

  beforeAll(async () => {
    t = await createTestApp();
    dir = path.join(os.tmpdir(), `openkeep-backup-fail-${randomUUID()}`);
    for (const key of ['a', 'b', 'c'] as const) {
      const email = `backup-fail-${key}@example.com`;
      await t.signUp(email, key);
      const [row] = await t.db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.email, email));
      ids[key] = row!.id;
    }
  });
  afterAll(async () => {
    failing.userId = null;
    await t.close();
    await fsp.rm(dir, { recursive: true, force: true });
  });

  const run = (now: string, keep = 2) =>
    runScheduledBackup(t.db, t.storage, { dir, keep, now: new Date(now) });
  const files = async (id: string) => (await fsp.readdir(path.join(dir, id))).sort();

  it("counts the failure, keeps that account's older archives and leaves the others alone", async () => {
    expect(await run('2026-08-01T03:00:00Z')).toMatchObject({ users: 3, written: 3, failed: 0 });

    failing.userId = ids.b;
    const second = await run('2026-08-02T03:00:00Z');
    expect(second).toMatchObject({ users: 3, written: 2, failed: 1 });

    // The broken account: yesterday's archive is intact, nothing half-written.
    expect(await files(ids.b)).toEqual(['openkeep-20260801T030000Z.zip']);
    // The rest were not held hostage by it.
    for (const id of [ids.a, ids.c]) {
      expect(await files(id)).toEqual([
        'openkeep-20260801T030000Z.zip',
        'openkeep-20260802T030000Z.zip',
      ]);
    }

    // A failing account is not rotated either: with keep=1 its only good copy stays.
    const third = await run('2026-08-03T03:00:00Z', 1);
    expect(third).toMatchObject({ written: 2, failed: 1 });
    expect(await files(ids.b)).toEqual(['openkeep-20260801T030000Z.zip']);
    expect(await files(ids.a)).toEqual(['openkeep-20260803T030000Z.zip']);

    // And it heals by itself the next night.
    failing.userId = null;
    expect(await run('2026-08-04T03:00:00Z', 2)).toMatchObject({ written: 3, failed: 0 });
    expect(await files(ids.b)).toEqual([
      'openkeep-20260801T030000Z.zip',
      'openkeep-20260804T030000Z.zip',
    ]);
  });

  it('rotation ignores an orphan .part and a file that is not its own', async () => {
    const own = path.join(dir, ids.c);
    await fsp.writeFile(path.join(own, 'openkeep-20260101T000000Z.zip.part'), 'crashed earlier');
    await fsp.writeFile(path.join(own, 'my-notes.txt'), 'put here by the operator');
    await fsp.writeFile(path.join(own, 'openkeep-2026-bad-name.zip'), 'not ours either');

    const result = await run('2026-08-05T03:00:00Z', 1);
    expect(result.failed).toBe(0);
    expect(await files(ids.c)).toEqual(
      [
        'openkeep-2026-bad-name.zip',
        'openkeep-20260101T000000Z.zip.part',
        'openkeep-20260805T030000Z.zip',
        'my-notes.txt',
      ].sort(),
    );
  });
});
