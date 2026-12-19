import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { asc } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { user } from '../../db/schema/auth.js';
import type { Storage } from '../../lib/storage.js';
import { writeExportZip } from '../import-export/service.js';

/** `openkeep-20260731T031500Z.zip` — sortable as a plain string, no parsing. */
const FILE_RE = /^openkeep-\d{8}T\d{6}Z\.zip$/;

/**
 * Timestamp for a backup file name: the ISO instant with the separators the
 * file system dislikes removed, seconds resolution, always UTC. Lexicographic
 * order is chronological order, which is what the rotation below leans on.
 */
export function backupStamp(now: Date): string {
  return `${now.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
}

/**
 * Keep the newest `keep` archives in `dir`, delete the rest, and report how
 * many went. Only files this job wrote are considered — anything else the
 * operator parked in the directory is none of our business.
 */
async function rotate(dir: string, keep: number): Promise<number> {
  const names = (await fsp.readdir(dir).catch(() => [] as string[]))
    .filter((name) => FILE_RE.test(name))
    .sort();
  const stale = names.slice(0, Math.max(0, names.length - keep));
  for (const name of stale) await fsp.rm(path.join(dir, name), { force: true });
  return stale.length;
}

/**
 * The bucket flavor of `rotate`: the same rule over `backups/<userId>/` objects. A failed
 * delete is not fatal — the next run rotates again — so it is counted as not removed.
 */
async function rotateBucket(storage: Storage, userId: string, keep: number): Promise<number> {
  const names: string[] = [];
  for await (const obj of storage.list('backups', `${userId}/`)) {
    if (FILE_RE.test(obj.key.slice(userId.length + 1))) names.push(obj.key);
  }
  names.sort();
  let removed = 0;
  for (const key of names.slice(0, Math.max(0, names.length - keep))) {
    await storage.remove('backups', key).then(
      () => removed++,
      () => {},
    );
  }
  return removed;
}

export interface BackupLocation {
  dir: string;
  target?: 'dir' | 'bucket';
}

/**
 * Delete every scheduled archive of one account. Called when the account is
 * deleted — "deleted for good" must include the copies this job made — and by
 * the run itself for any account that no longer exists. As in rotation, only
 * files this job wrote are touched; the account's folder goes only once empty.
 */
export async function removeUserBackups(
  storage: Storage | undefined,
  location: BackupLocation,
  userId: string,
): Promise<number> {
  let removed = 0;
  if (location.target === 'bucket') {
    if (!storage) return 0;
    const prefix = `${userId}/`;
    for await (const obj of storage.list('backups', prefix)) {
      if (!FILE_RE.test(obj.key.slice(prefix.length))) continue;
      await storage.remove('backups', obj.key);
      removed++;
    }
    return removed;
  }
  const dir = path.join(location.dir, userId);
  const names = await fsp.readdir(dir).catch(() => [] as string[]);
  for (const name of names) {
    if (!FILE_RE.test(name) && !FILE_RE.test(name.replace(/\.part$/, ''))) continue;
    await fsp.rm(path.join(dir, name), { force: true });
    removed++;
  }
  // Not recursive: whatever else sits there is the operator's.
  await fsp.rmdir(dir).catch(() => {});
  return removed;
}

/** Account folders (or bucket prefixes) the backup area holds. */
async function backedUpUserIds(storage: Storage, location: BackupLocation): Promise<Set<string>> {
  const ids = new Set<string>();
  if (location.target === 'bucket') {
    for await (const obj of storage.list('backups')) {
      const slash = obj.key.indexOf('/');
      if (slash > 0) ids.add(obj.key.slice(0, slash));
    }
    return ids;
  }
  const entries = await fsp.readdir(location.dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) if (entry.isDirectory()) ids.add(entry.name);
  return ids;
}

export interface BackupResult {
  users: number;
  written: number;
  failed: number;
  removed: number;
}

/**
 * Scheduled backup: one export archive per account, under `<dir>/<userId>/`,
 * rotated to the newest `keep`.
 *
 * Per account rather than one archive for the instance because the export
 * *is* per account — same file the user downloads from Settings, so restoring
 * is the import flow that already exists rather than a second format nobody
 * tests. One account failing does not abort the run: the rest still get a
 * backup, and the caller logs the count.
 */
export async function runScheduledBackup(
  db: Db,
  storage: Storage,
  options: { dir: string; keep: number; target?: 'dir' | 'bucket'; now?: Date },
): Promise<BackupResult> {
  const now = options.now ?? new Date();
  const stamp = backupStamp(now);
  const users = await db.select({ id: user.id }).from(user).orderBy(asc(user.id));

  let written = 0;
  let failed = 0;
  let removed = 0;
  for (const row of users) {
    if (options.target === 'bucket') {
      // Built on the local scratch disk (a zip is written with random access), then
      // uploaded as a stream, so nothing here holds an archive in memory.
      const scratch = storage.scratchPath(storage.newKey('zip'));
      try {
        await writeExportZip(db, storage, row.id, scratch);
        await storage.write(
          'backups',
          `${row.id}/openkeep-${stamp}.zip`,
          fs.createReadStream(scratch),
        );
        written++;
      } catch {
        failed++;
        continue;
      } finally {
        await fsp.rm(scratch, { force: true }).catch(() => {});
      }
      removed += await rotateBucket(storage, row.id, options.keep);
      continue;
    }
    const dir = path.join(options.dir, row.id);
    const target = path.join(dir, `openkeep-${stamp}.zip`);
    try {
      await fsp.mkdir(dir, { recursive: true });
      // Written aside and renamed: a crash mid-archive must not leave a
      // truncated file that looks like a backup — and rotation only ever sees
      // finished ones, since `.part` does not match the name pattern.
      const part = `${target}.part`;
      await writeExportZip(db, storage, row.id, part);
      await fsp.rename(part, target);
      written++;
    } catch {
      failed++;
      await fsp.rm(`${target}.part`, { force: true }).catch(() => {});
      // A failed run must not rotate this account's good archives away.
      continue;
    }
    removed += await rotate(dir, options.keep);
  }

  // Archives of accounts that are gone (deleted before deletion learned to
  // take its backups, or whose cleanup failed) would otherwise sit here
  // forever, past any rotation: this run is the only thing that walks them.
  const live = new Set(users.map((u) => u.id));
  for (const id of await backedUpUserIds(storage, options)) {
    if (!live.has(id)) removed += await removeUserBackups(storage, options, id);
  }

  return { users: users.length, written, failed, removed };
}
