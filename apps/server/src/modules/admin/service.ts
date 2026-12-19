import type { AdminOverview, AdminUserPage, DeleteUserResult } from '@openkeep/shared';
import { APP_VERSION } from '@openkeep/shared';
import { verifyPassword } from 'better-auth/crypto';
import { and, asc, count, eq, ilike, inArray, or, sql, sum } from 'drizzle-orm';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { attachments } from '../../db/schema/attachments.js';
import { account as accountTable, user as userTable } from '../../db/schema/auth.js';
import { instanceSettings } from '../../db/schema/instance.js';
import { labels as labelsTable } from '../../db/schema/labels.js';
import { notes } from '../../db/schema/notes.js';
import { errors } from '../../lib/errors.js';
import type { Storage } from '../../lib/storage.js';
import { attachmentKeysForNotes, unlinkAttachmentFiles } from '../attachments/service.js';
import { removeUserBackups } from '../backup/service.js';

/** True when the address is one ADMIN_EMAILS names, whoever holds it. */
export function isAdminAddress(config: Config, email: string): boolean {
  return config.adminEmails.includes(email.toLowerCase());
}

/**
 * An account administers the instance when ADMIN_EMAILS names its address AND
 * the address is proven to be its holder's. OpenKeep never mails a link, so a
 * password sign-up proves nothing: whoever registered an admin address first —
 * a second, not-yet-created admin, say — would otherwise own the panel. The
 * proof is a provider that vouches for the address (`email_verified` from
 * Google, GitHub or the OIDC provider) or the operator, from the server's
 * shell (`admin:verify-email`, which also asks for the account's password).
 *
 * Accounts created before the rule arrived are grandfathered (DECISIONS #68):
 * on an upgraded instance the admin registered before anyone could squat the
 * address, so the old status quo stands for them; `proofCutoff` is when the
 * migration ran, earlier than every account on a fresh install.
 */
export function isAdmin(
  config: Config,
  account: { email: string; emailVerified: boolean; createdAt: Date },
  proofCutoff: Date | null,
): boolean {
  if (!isAdminAddress(config, account.email)) return false;
  return account.emailVerified || (proofCutoff !== null && account.createdAt < proofCutoff);
}

/** When the proof rule arrived on this instance; null grandfathers nobody. */
export async function getAdminProofCutoff(db: Db): Promise<Date | null> {
  const [row] = await db
    .select({ cutoff: instanceSettings.adminProofCutoff })
    .from(instanceSettings)
    .where(eq(instanceSettings.id, 'singleton'));
  return row?.cutoff ?? null;
}

/**
 * Whether this user administers the instance, read from the database rather
 * than the session: the session is cached in a cookie for five minutes, and a
 * verification done from the shell should count on the next request.
 */
export async function isAdminUser(db: Db, config: Config, userId: string): Promise<boolean> {
  if (config.adminEmails.length === 0) return false;
  const [account] = await db
    .select({
      email: userTable.email,
      emailVerified: userTable.emailVerified,
      createdAt: userTable.createdAt,
    })
    .from(userTable)
    .where(eq(userTable.id, userId));
  return account ? isAdmin(config, account, await getAdminProofCutoff(db)) : false;
}

export type VerifyEmailOutcome =
  | 'verified'
  | 'already-verified'
  | 'no-account'
  | 'no-password'
  | 'wrong-password';

/**
 * The operator's way to prove an address held by a password account. Shell
 * access alone is not enough: on an instance that was open, a stranger may
 * have registered the address first, and verifying *their* account would hand
 * them the panel. So the account's own password has to be typed too — the
 * operator proves both that they run the machine and that the account is theirs.
 */
export async function verifyAccountEmail(
  db: Db,
  email: string,
  password: string,
): Promise<VerifyEmailOutcome> {
  const [found] = await db
    .select({ id: userTable.id, emailVerified: userTable.emailVerified })
    .from(userTable)
    .where(eq(sql`lower(${userTable.email})`, email.trim().toLowerCase()));
  if (!found) return 'no-account';
  if (found.emailVerified) return 'already-verified';
  const [credential] = await db
    .select({ hash: accountTable.password })
    .from(accountTable)
    .where(and(eq(accountTable.userId, found.id), eq(accountTable.providerId, 'credential')));
  if (!credential?.hash) return 'no-password';
  if (!(await verifyPassword({ hash: credential.hash, password }))) return 'wrong-password';
  await db
    .update(userTable)
    .set({ emailVerified: true, updatedAt: new Date() })
    .where(eq(userTable.id, found.id));
  return 'verified';
}

/**
 * ADMIN_EMAILS addresses whose account exists but does not count yet (neither
 * verified nor grandfathered) — logged at boot.
 */
export async function unverifiedAdminAccounts(db: Db, config: Config): Promise<string[]> {
  if (config.adminEmails.length === 0) return [];
  const cutoff = await getAdminProofCutoff(db);
  const rows = await db
    .select({
      email: userTable.email,
      emailVerified: userTable.emailVerified,
      createdAt: userTable.createdAt,
    })
    .from(userTable)
    .where(
      and(
        inArray(sql<string>`lower(${userTable.email})`, config.adminEmails),
        eq(userTable.emailVerified, false),
      ),
    );
  return rows.filter((r) => !isAdmin(config, r, cutoff)).map((r) => r.email);
}

/**
 * The instance row, or the defaults when nobody has ever flipped a switch.
 * Read on every sign-up attempt, so it must not depend on a seeded row.
 */
export async function getInstanceSettings(db: Db): Promise<{ signupEnabled: boolean }> {
  const [row] = await db
    .select({ signupEnabled: instanceSettings.signupEnabled })
    .from(instanceSettings)
    .where(eq(instanceSettings.id, 'singleton'));
  return { signupEnabled: row?.signupEnabled ?? true };
}

export async function setInstanceSettings(
  db: Db,
  patch: { signupEnabled: boolean },
): Promise<{ signupEnabled: boolean }> {
  const [row] = await db
    .insert(instanceSettings)
    .values({ id: 'singleton', signupEnabled: patch.signupEnabled })
    .onConflictDoUpdate({
      target: instanceSettings.id,
      set: { signupEnabled: patch.signupEnabled, updatedAt: new Date() },
    })
    .returning({ signupEnabled: instanceSettings.signupEnabled });
  return { signupEnabled: row?.signupEnabled ?? patch.signupEnabled };
}

/** `sum()` is a bigint over an empty set: null, and a string otherwise. */
function toBytes(value: string | number | null): number {
  return value === null ? 0 : Number(value);
}

export async function getOverview(db: Db, config: Config): Promise<AdminOverview> {
  const [{ signupEnabled }, [users], [notesTotal], [files]] = await Promise.all([
    getInstanceSettings(db),
    db.select({ n: count() }).from(userTable),
    db.select({ n: count() }).from(notes),
    db.select({ n: count(), bytes: sum(attachments.size) }).from(attachments),
  ]);
  return {
    signupEnabled,
    version: APP_VERSION,
    storageQuotaBytes: config.storageQuotaBytes,
    totals: {
      users: users?.n ?? 0,
      notes: notesTotal?.n ?? 0,
      attachments: files?.n ?? 0,
      storageBytes: toBytes(files?.bytes ?? null),
    },
  };
}

/**
 * A page of accounts with what each costs the instance: notes owned (trash
 * included — those files are still on disk) and the bytes of their attachments.
 *
 * The page is drawn first and the three totals are then asked only about the
 * ids on it. Two reasons: an instance can hold far more accounts than a dialog
 * should render (a long-lived dev database already holds thousands), and the
 * counts must be separate queries anyway — notes and labels are independent
 * one-to-many branches off the same user, so joining both at once multiplies
 * the rows and every count lies.
 */
export async function listUsers(
  db: Db,
  config: Config,
  opts: { q?: string | undefined; limit: number },
): Promise<AdminUserPage> {
  const needle = opts.q?.trim();
  const match = needle
    ? or(ilike(userTable.email, `%${needle}%`), ilike(userTable.name, `%${needle}%`))
    : undefined;

  const cutoff = await getAdminProofCutoff(db);
  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: userTable.id,
        email: userTable.email,
        name: userTable.name,
        emailVerified: userTable.emailVerified,
        createdAt: userTable.createdAt,
      })
      .from(userTable)
      .where(match)
      .orderBy(asc(userTable.createdAt))
      .limit(opts.limit),
    db.select({ n: count() }).from(userTable).where(match),
  ]);

  const ids = rows.map((r) => r.id);
  const [noteCounts, labelCounts, bytes] =
    ids.length === 0
      ? [[], [], []]
      : await Promise.all([
          db
            .select({ userId: notes.ownerId, n: count() })
            .from(notes)
            .where(inArray(notes.ownerId, ids))
            .groupBy(notes.ownerId),
          db
            .select({ userId: labelsTable.userId, n: count() })
            .from(labelsTable)
            .where(inArray(labelsTable.userId, ids))
            .groupBy(labelsTable.userId),
          db
            .select({ userId: notes.ownerId, bytes: sum(attachments.size) })
            .from(attachments)
            .innerJoin(notes, eq(notes.id, attachments.noteId))
            .where(inArray(notes.ownerId, ids))
            .groupBy(notes.ownerId),
        ]);

  const noteMap = new Map(noteCounts.map((r) => [r.userId, r.n]));
  const labelMap = new Map(labelCounts.map((r) => [r.userId, r.n]));
  const byteMap = new Map(bytes.map((r) => [r.userId, toBytes(r.bytes)]));

  return {
    total: totals?.n ?? 0,
    users: rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      createdAt: r.createdAt.toISOString(),
      admin: isAdmin(config, r, cutoff),
      notes: noteMap.get(r.id) ?? 0,
      labels: labelMap.get(r.id) ?? 0,
      storageBytes: byteMap.get(r.id) ?? 0,
    })),
  };
}

/**
 * Delete an account and everything hanging off it. Every user-scoped table
 * cascades from `user`, so the row going away is the deletion; the part the
 * database cannot do is the attachment files, collected before the rows are
 * gone and unlinked after, and the account's scheduled backup archives.
 *
 * An admin account (see `isAdmin`) is refused: the env is the authority, so
 * deleting the row would leave a name that signs straight back in — and, when
 * it is your own, would lock you out of the panel that could undo it.
 */
export async function deleteUser(
  db: Db,
  config: Config,
  targetId: string,
  storage?: Storage,
): Promise<DeleteUserResult> {
  const [target] = await db
    .select({
      id: userTable.id,
      email: userTable.email,
      emailVerified: userTable.emailVerified,
      createdAt: userTable.createdAt,
    })
    .from(userTable)
    .where(eq(userTable.id, targetId));
  if (!target) throw errors.notFound('No such user');
  // Only a real admin is protected: an unproven account squatting an admin
  // address is exactly what an admin must be able to delete.
  if (isAdmin(config, target, await getAdminProofCutoff(db))) {
    throw errors.forbidden('Remove the address from ADMIN_EMAILS before deleting this account');
  }

  const ownedIds = (
    await db.select({ id: notes.id }).from(notes).where(eq(notes.ownerId, targetId))
  ).map((r) => r.id);
  const keys = await attachmentKeysForNotes(db, ownedIds);

  await db.delete(userTable).where(eq(userTable.id, targetId));
  if (storage && keys.length > 0) await unlinkAttachmentFiles(storage, keys);
  // The scheduled backups hold the same notes in the clear; the next backup
  // run also sweeps any this misses.
  await removeUserBackups(
    storage,
    { dir: config.backupDirAbs, target: config.BACKUP_TARGET },
    targetId,
  );
  return { notes: ownedIds.length };
}
