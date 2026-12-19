import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AdminOverview, AdminUserPage, FullNote, InstanceMeta } from '@openkeep/shared';
import { eq, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachments as attachmentsTable } from '../../src/db/schema/attachments.js';
import { user as userTable } from '../../src/db/schema/auth.js';
import {
  getAdminProofCutoff,
  unverifiedAdminAccounts,
  verifyAccountEmail,
} from '../../src/modules/admin/service.js';
import { runScheduledBackup } from '../../src/modules/backup/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

let addressSeq = 0;
/** /api/auth POSTs are limited per client; each sign-in gets its own address. */
const nextAddress = () => `10.92.${Math.floor(addressSeq / 250)}.${(addressSeq++ % 250) + 1}`;

/** A fresh session: the cookie cache would otherwise keep the pre-verification user. */
async function signIn(t: TestApp, email: string, password = 'password-123'): Promise<string> {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    remoteAddress: nextAddress(),
    payload: { email, password },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

/** What an owner does once: sign up, prove the address from the shell, sign in. */
async function signUpAdmin(t: TestApp, email: string, name: string): Promise<string> {
  await t.signUp(email, name);
  expect(await verifyAccountEmail(t.db, email, 'password-123')).toBe('verified');
  return signIn(t, email);
}

const BOSS = 'boss@example.com';
const PLAIN = 'plain@example.com';

describe('admin', () => {
  let t: TestApp;
  let boss: string;
  let plain: string;

  beforeAll(async () => {
    t = await createTestApp({ ADMIN_EMAILS: ` ${BOSS.toUpperCase()} , ` });
    boss = await signUpAdmin(t, BOSS, 'Boss');
    plain = await t.signUp(PLAIN, 'Plain');
  });
  afterAll(async () => {
    await t.close();
  });

  const get = (url: string, as: string) =>
    t.app.inject({ method: 'GET', url, headers: { cookie: as } });

  it('tells each account whether it administers the instance', async () => {
    // The env is matched case-insensitively and survives sloppy spacing.
    expect((await get('/api/admin/me', boss)).json()).toEqual({ admin: true });
    expect((await get('/api/admin/me', plain)).json()).toEqual({ admin: false });
  });

  it('keeps every other admin route to admins, and out of PAT reach', async () => {
    expect((await get('/api/admin/users', plain)).statusCode).toBe(403);
    expect((await get('/api/admin/overview', plain)).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: '/api/admin/users' })).statusCode).toBe(401);

    const token = await t.app.inject({
      method: 'POST',
      url: '/api/tokens',
      headers: { cookie: boss },
      payload: { name: 'agent' },
    });
    expect(token.statusCode).toBe(201);
    const { token: secret } = token.json() as { token: string };
    const asPat = await t.app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(asPat.statusCode).toBe(403);
  });

  it('reports what each account costs the instance', async () => {
    const note = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: plain },
      payload: { title: 'Mine' },
    });
    expect(note.statusCode).toBe(201);
    await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie: plain },
      payload: { name: 'work' },
    });

    const page = (await get('/api/admin/users', boss)).json() as AdminUserPage;
    const row = page.users.find((u) => u.email === PLAIN);
    expect(row).toBeDefined();
    expect(row?.admin).toBe(false);
    expect(row?.notes).toBe(1);
    expect(row?.labels).toBe(1);
    expect(row?.storageBytes).toBe(0);
    expect(page.users.find((u) => u.email === BOSS)?.admin).toBe(true);

    const overview = (await get('/api/admin/overview', boss)).json() as AdminOverview;
    expect(overview.totals.users).toBe(2);
    expect(overview.totals.notes).toBe(1);
    expect(overview.signupEnabled).toBe(true);
  });

  it('answers with a page and a total, searchable by name or email', async () => {
    const all = (await get('/api/admin/users', boss)).json() as AdminUserPage;
    expect(all.total).toBe(all.users.length);

    const byEmail = (await get('/api/admin/users?q=PLAIN@exam', boss)).json() as AdminUserPage;
    expect(byEmail.users.map((u) => u.email)).toEqual([PLAIN]);
    expect(byEmail.total).toBe(1);

    const byName = (await get('/api/admin/users?q=oss', boss)).json() as AdminUserPage;
    expect(byName.users.map((u) => u.email)).toEqual([BOSS]);

    // `total` counts the matches, not the page: a limit narrows one, not both.
    const limited = (await get('/api/admin/users?limit=1', boss)).json() as AdminUserPage;
    expect(limited.users).toHaveLength(1);
    expect(limited.total).toBe(all.total);

    expect((await get('/api/admin/users?q=nobody-here', boss)).json()).toEqual({
      users: [],
      total: 0,
    });
  });

  it('closes public sign-up at the one place an account is born', async () => {
    const patch = await t.app.inject({
      method: 'PATCH',
      url: '/api/admin/instance',
      headers: { cookie: boss },
      payload: { signupEnabled: false },
    });
    expect(patch.statusCode).toBe(200);
    expect((patch.json() as AdminOverview).signupEnabled).toBe(false);

    // The login page stops offering the form because meta says so.
    const meta = (await t.app.inject({ method: 'GET', url: '/api/meta' })).json() as InstanceMeta;
    expect(meta.signupEnabled).toBe(false);

    const closed = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      payload: { email: 'late@example.com', password: 'password-123', name: 'Late' },
    });
    expect(closed.statusCode).toBe(403);

    // Signing IN still works — closed means no new accounts, not a locked door.
    const signIn = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      payload: { email: PLAIN, password: 'password-123' },
    });
    expect(signIn.statusCode).toBe(200);

    const reopen = await t.app.inject({
      method: 'PATCH',
      url: '/api/admin/instance',
      headers: { cookie: boss },
      payload: { signupEnabled: true },
    });
    expect((reopen.json() as AdminOverview).signupEnabled).toBe(true);
  });

  it('deletes an account with everything hanging off it', async () => {
    const victim = await t.signUp('victim@example.com', 'Victim');
    const note = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: victim },
      payload: { title: 'Goes with me' },
    });
    const { id: noteId } = note.json() as FullNote;
    const { users } = (await get('/api/admin/users', boss)).json() as AdminUserPage;
    const target = users.find((u) => u.email === 'victim@example.com');
    expect(target).toBeDefined();

    const purge = (payload: Record<string, unknown>) =>
      t.app.inject({
        method: 'POST',
        url: `/api/admin/users/${target?.id}/delete`,
        headers: { cookie: boss },
        payload,
      });

    expect((await purge({})).statusCode).toBe(400);
    expect((await purge({ confirm: 'yes' })).statusCode).toBe(400);

    const done = await purge({ confirm: 'delete-user' });
    expect(done.statusCode).toBe(200);
    expect(done.json()).toEqual({ notes: 1 });

    // Their session row cascaded away, but Better Auth answers from the signed
    // session cookie for up to 5 minutes (cookieCache), so the browser that was
    // open when the account went is not logged out on the spot — it is looking
    // at an account with nothing left in it.
    expect((await get('/api/notes', victim)).json()).toEqual([]);
    expect((await get(`/api/notes/${noteId}`, victim)).statusCode).toBe(404);
    expect((await get(`/api/notes/${noteId}`, boss)).statusCode).toBe(404);
    const after = (await get('/api/admin/users', boss)).json() as AdminUserPage;
    expect(after.users.some((u) => u.email === 'victim@example.com')).toBe(false);
  });

  it('refuses to delete an account the env still calls an admin', async () => {
    const { users } = (await get('/api/admin/users', boss)).json() as AdminUserPage;
    const self = users.find((u) => u.email === BOSS);
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/admin/users/${self?.id}/delete`,
      headers: { cookie: boss },
      payload: { confirm: 'delete-user' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('has no panel at all when ADMIN_EMAILS is unset', async () => {
    const open = await createTestApp();
    try {
      const cookie = await open.signUp('nobody@example.com', 'Nobody');
      expect(
        (
          await open.app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie } })
        ).json(),
      ).toEqual({ admin: false });
      expect(
        (await open.app.inject({ method: 'GET', url: '/api/admin/users', headers: { cookie } }))
          .statusCode,
      ).toBe(403);
    } finally {
      await open.close();
    }
  });

  it('counts an admin address only once the address is proven', async () => {
    const owner = 'second-owner@example.com';
    const proven = await createTestApp({ ADMIN_EMAILS: `${BOSS},${owner}` });
    try {
      // Typing a listed address into the form proves nothing: whoever got
      // there first would otherwise hold the panel.
      const squatter = await proven.signUp(owner, 'Who knows');
      const me = (as: string) =>
        proven.app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie: as } });
      expect((await me(squatter)).json()).toEqual({ admin: false });
      expect(
        (
          await proven.app.inject({
            method: 'GET',
            url: '/api/admin/users',
            headers: { cookie: squatter },
          })
        ).statusCode,
      ).toBe(403);

      // The operator's shell check wants the account's own password too.
      expect(await verifyAccountEmail(proven.db, owner, 'not-the-password')).toBe('wrong-password');
      expect(await verifyAccountEmail(proven.db, 'ghost@example.com', 'x')).toBe('no-account');
      expect((await me(await signIn(proven, owner))).json()).toEqual({ admin: false });
      // What the boot log warns about.
      expect(await unverifiedAdminAccounts(proven.db, proven.config)).toEqual([owner]);

      expect(await verifyAccountEmail(proven.db, owner.toUpperCase(), 'password-123')).toBe(
        'verified',
      );
      expect(await unverifiedAdminAccounts(proven.db, proven.config)).toEqual([]);
      expect(await verifyAccountEmail(proven.db, owner, 'password-123')).toBe('already-verified');
      expect((await me(await signIn(proven, owner))).json()).toEqual({ admin: true });
    } finally {
      await proven.close();
    }
  });

  it('lets an admin delete an unproven account sitting on an admin address', async () => {
    const squat = await createTestApp({ ADMIN_EMAILS: `${BOSS},taken@example.com` });
    try {
      const admin = await signUpAdmin(squat, BOSS, 'Boss');
      await squat.signUp('taken@example.com', 'Squatter');
      const { users } = (
        await squat.app.inject({
          method: 'GET',
          url: '/api/admin/users',
          headers: { cookie: admin },
        })
      ).json() as AdminUserPage;
      const squatter = users.find((u) => u.email === 'taken@example.com');
      expect(squatter?.admin).toBe(false);
      const res = await squat.app.inject({
        method: 'POST',
        url: `/api/admin/users/${squatter?.id}/delete`,
        headers: { cookie: admin },
        payload: { confirm: 'delete-user' },
      });
      expect(res.statusCode).toBe(200);
    } finally {
      await squat.close();
    }
  });

  it('turns an unproven admin address away from a closed instance like anyone else', async () => {
    const closed = await createTestApp({
      ADMIN_EMAILS: 'owner@example.com,second@example.com',
    });
    try {
      const first = await signUpAdmin(closed, 'owner@example.com', 'Owner');
      const patch = await closed.app.inject({
        method: 'PATCH',
        url: '/api/admin/instance',
        headers: { cookie: first },
        payload: { signupEnabled: false },
      });
      expect(patch.statusCode).toBe(200);
      const stranger = await closed.app.inject({
        method: 'POST',
        url: '/api/auth/sign-up/email',
        payload: { email: 'stranger@example.com', password: 'password-123', name: 'S' },
      });
      expect(stranger.statusCode).toBe(403);
      // A listed address typed into the form is no proof either: on a closed
      // instance it would be a way in for whoever guesses the list. The owner
      // signs in through a provider that vouches for it (oidc.test.ts).
      const secondAdmin = await closed.app.inject({
        method: 'POST',
        url: '/api/auth/sign-up/email',
        payload: { email: 'second@example.com', password: 'password-123', name: 'Second' },
      });
      expect(secondAdmin.statusCode).toBe(403);
    } finally {
      await closed.close();
    }
  });

  it("takes the account's scheduled backups with it", async () => {
    const backupDir = path.join(os.tmpdir(), `openkeep-admin-backup-${randomUUID()}`);
    const app = await createTestApp({ ADMIN_EMAILS: BOSS, BACKUP_DIR: backupDir });
    try {
      const admin = await signUpAdmin(app, BOSS, 'Boss');
      const leaving = await app.signUp('leaving@example.com', 'Leaving');
      await app.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: leaving },
        payload: { title: 'Kept in a backup' },
      });
      await runScheduledBackup(app.db, app.storage, { dir: backupDir, keep: 3 });
      const { users } = (
        await app.app.inject({
          method: 'GET',
          url: '/api/admin/users',
          headers: { cookie: admin },
        })
      ).json() as AdminUserPage;
      const target = users.find((u) => u.email === 'leaving@example.com');
      expect(await fsp.readdir(path.join(backupDir, target?.id ?? ''))).toHaveLength(1);

      const res = await app.app.inject({
        method: 'POST',
        url: `/api/admin/users/${target?.id}/delete`,
        headers: { cookie: admin },
        payload: { confirm: 'delete-user' },
      });
      expect(res.statusCode).toBe(200);
      expect(await fsp.readdir(backupDir)).not.toContain(target?.id);
    } finally {
      await app.close();
      await fsp.rm(backupDir, { recursive: true, force: true });
    }
  });

  it('counts real attachment bytes per account and in the totals, and frees the files on delete', async () => {
    const app = await createTestApp({ ADMIN_EMAILS: BOSS, USER_STORAGE_QUOTA_MB: '5' });
    try {
      const admin = await signUpAdmin(app, BOSS, 'Boss');
      const owner = await app.signUp('weighty@example.com', 'Weighty');
      const note = (
        await app.app.inject({
          method: 'POST',
          url: '/api/notes',
          headers: { cookie: owner },
          payload: { title: 'With a picture and a file' },
        })
      ).json() as FullNote;

      const boundary = '----okboundaryadmin';
      const part = (data: Buffer, filename: string, type: string) => ({
        payload: Buffer.concat([
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
          ),
          data,
          Buffer.from(`\r\n--${boundary}--\r\n`),
        ]),
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      });
      const png = await sharp({
        create: { width: 40, height: 40, channels: 3, background: { r: 9, g: 9, b: 9 } },
      })
        .png()
        .toBuffer();
      const image = part(png, 'pic.png', 'image/png');
      const up = await app.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/attachments`,
        headers: { ...image.headers, cookie: owner },
        payload: image.payload,
      });
      expect(up.statusCode, up.body).toBe(201);
      const file = part(Buffer.alloc(1500, 'a'), 'notes.txt', 'text/plain');
      const up2 = await app.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/files`,
        headers: { ...file.headers, cookie: owner },
        payload: file.payload,
      });
      expect(up2.statusCode, up2.body).toBe(201);
      const rows = await app.db
        .select()
        .from(attachmentsTable)
        .where(eq(attachmentsTable.noteId, note.id));
      expect(rows).toHaveLength(2);
      const expected = rows.reduce((n, r) => n + r.size, 0);
      expect(rows.find((r) => r.kind === 'image')?.size).toBeGreaterThan(0);
      expect(rows.find((r) => r.kind === 'file')?.size).toBe(1500);
      for (const row of rows)
        expect(await app.storage.exists('attachments', row.storageKey)).toBe(true);

      const asAdmin = (url: string) =>
        app.app.inject({ method: 'GET', url, headers: { cookie: admin } });
      const { users } = (await asAdmin('/api/admin/users')).json() as AdminUserPage;
      const mine = users.find((u) => u.email === 'weighty@example.com');
      expect(mine?.storageBytes).toBe(expected);
      expect(users.find((u) => u.email === BOSS)?.storageBytes).toBe(0);

      const overview = (await asAdmin('/api/admin/overview')).json() as AdminOverview;
      expect(overview.totals.storageBytes).toBe(expected);
      expect(overview.totals.attachments).toBe(2);
      // The ceiling the panel's "over limit" row is read against.
      expect(overview.storageQuotaBytes).toBe(5 * 1024 * 1024);

      const gone = await app.app.inject({
        method: 'POST',
        url: `/api/admin/users/${mine?.id}/delete`,
        headers: { cookie: admin },
        payload: { confirm: 'delete-user' },
      });
      expect(gone.statusCode).toBe(200);

      // The rows went with the account, and so did the bytes on disk.
      expect(
        await app.db.select().from(attachmentsTable).where(eq(attachmentsTable.noteId, note.id)),
      ).toHaveLength(0);
      for (const row of rows) {
        expect(await app.storage.exists('attachments', row.storageKey)).toBe(false);
        if (row.thumbKey) expect(await app.storage.exists('thumbs', row.thumbKey)).toBe(false);
      }
      const after = (await asAdmin('/api/admin/overview')).json() as AdminOverview;
      expect(after.totals.storageBytes).toBe(0);
    } finally {
      await app.close();
    }
  });

  describe('the upgrade that brought the proof rule', () => {
    /** The cutoff statement of migration 0033, run as an upgrade would run it. */
    const upgrade = async (db: TestApp['db']) => {
      const file = readFileSync(
        new URL('../../drizzle/0033_admin-proof-cutoff.sql', import.meta.url),
        'utf8',
      );
      const insert = file.split('--> statement-breakpoint')[1];
      if (!insert) throw new Error('migration 0033 lost its cutoff statement');
      await db.execute(sql.raw(insert));
    };

    it('keeps the panel for an admin who registered before it, and only for them', async () => {
      const app = await createTestApp({ ADMIN_EMAILS: 'old@example.com,new@example.com' });
      try {
        // The instance as it was before this release: no cutoff recorded.
        await app.db.execute(sql`UPDATE instance_settings SET admin_proof_cutoff = NULL`);
        const old = await app.signUp('old@example.com', 'Old admin');
        const me = async (cookie: string) =>
          (
            await app.app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie } })
          ).json();
        expect(await me(old)).toEqual({ admin: false });

        await upgrade(app.db);
        // Same session, unverified address: the existing admin keeps the panel.
        expect(await me(old)).toEqual({ admin: true });
        expect(await unverifiedAdminAccounts(app.db, app.config)).toEqual([]);

        // A listed address registered after the upgrade needs proof.
        const late = await app.signUp('new@example.com', 'Newcomer');
        expect(await me(late)).toEqual({ admin: false });
        expect(await unverifiedAdminAccounts(app.db, app.config)).toEqual(['new@example.com']);
        expect(await verifyAccountEmail(app.db, 'new@example.com', 'password-123')).toBe(
          'verified',
        );
        expect(await me(late)).toEqual({ admin: true });

        // Running the migration again never moves the cutoff.
        const cutoff = await getAdminProofCutoff(app.db);
        await upgrade(app.db);
        expect(await getAdminProofCutoff(app.db)).toEqual(cutoff);
      } finally {
        await app.close();
      }
    });

    it('grandfathers nobody on a fresh install', async () => {
      const app = await createTestApp({ ADMIN_EMAILS: 'first@example.com' });
      try {
        const cookie = await app.signUp('first@example.com', 'First');
        const cutoff = await getAdminProofCutoff(app.db);
        const [account] = await app.db.select({ createdAt: userTable.createdAt }).from(userTable);
        expect(cutoff).not.toBeNull();
        expect(cutoff?.getTime()).toBeLessThan(account?.createdAt.getTime() ?? 0);
        expect(
          (
            await app.app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie } })
          ).json(),
        ).toEqual({ admin: false });
      } finally {
        await app.close();
      }
    });
  });
});
