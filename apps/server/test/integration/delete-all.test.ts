import type { FullNote } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachments } from '../../src/db/schema/attachments.js';
import { reminders } from '../../src/db/schema/reminders.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

describe('delete all notes', () => {
  let t: TestApp;
  let mine: string;
  let theirs: string;

  beforeAll(async () => {
    t = await createTestApp();
    mine = await t.signUp('owner-purge@example.com', 'Owner');
    theirs = await t.signUp('friend-purge@example.com', 'Friend');
  });
  afterAll(async () => {
    await t.close();
  });

  const create = async (title: string, as = mine) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: as },
      payload: { title },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as FullNote;
  };

  const list = async (as = mine, view = 'active') => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/notes?view=${view}`,
      headers: { cookie: as },
    });
    return res.json() as FullNote[];
  };

  const deleteAll = (
    as = mine,
    payload: Record<string, unknown> = { confirm: 'delete-all-notes' },
  ) =>
    t.app.inject({
      method: 'POST',
      url: '/api/notes/delete-all',
      headers: { cookie: as },
      payload,
    });

  it('refuses without the literal confirmation in the body', async () => {
    await create('Still here');
    expect((await deleteAll(mine, {})).statusCode).toBe(400);
    expect((await deleteAll(mine, { confirm: true })).statusCode).toBe(400);
    expect((await deleteAll(mine, { confirm: 'yes' })).statusCode).toBe(400);
    expect(await list()).toHaveLength(1);
  });

  it('needs a session', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes/delete-all',
      payload: { confirm: 'delete-all-notes' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('deletes owned notes forever, leaves shared ones, and takes my labels with them', async () => {
    const label = await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie: mine },
      payload: { name: 'gone-too' },
    });
    expect(label.statusCode).toBe(201);

    // The friend's own label must survive: labels are per-user.
    const friendLabel = await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie: theirs },
      payload: { name: 'friend-label' },
    });
    expect(friendLabel.statusCode).toBe(201);

    const archived = await create('Archived one');
    await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${archived.id}/state`,
      headers: { cookie: mine },
      payload: { archived: true },
    });
    const trashed = await create('Trashed one');
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${trashed.id}/trash`,
      headers: { cookie: mine },
    });

    // A note owned by the friend and shared with me must survive.
    const friendNote = await create('Friend note', theirs);
    const invite = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${friendNote.id}/collaborators`,
      headers: { cookie: theirs },
      payload: { email: 'owner-purge@example.com' },
    });
    expect(invite.statusCode).toBe(201);
    expect((await list()).some((n) => n.id === friendNote.id)).toBe(true);

    const res = await deleteAll();
    expect(res.statusCode).toBe(200);
    const body = res.json() as { deleted: number; left: number; labels: number };
    // Everything I own, whatever view it was in: active, archived and trashed.
    expect(body.deleted).toBeGreaterThanOrEqual(3);
    expect(body.left).toBe(1);
    expect(body.labels).toBe(1);

    expect(await list()).toHaveLength(0);
    expect(await list(mine, 'archived')).toHaveLength(0);
    expect(await list(mine, 'trash')).toHaveLength(0);

    // The friend still has their note, minus one collaborator.
    const friendSide = await list(theirs);
    expect(friendSide.map((n) => n.id)).toContain(friendNote.id);
    expect(friendSide.find((n) => n.id === friendNote.id)?.collaborators).toHaveLength(1);

    // My labels went with my notes; the friend's own list is untouched.
    const labels = await t.app.inject({
      method: 'GET',
      url: '/api/labels',
      headers: { cookie: mine },
    });
    expect(labels.json()).toEqual([]);
    const friendLabels = await t.app.inject({
      method: 'GET',
      url: '/api/labels',
      headers: { cookie: theirs },
    });
    expect((friendLabels.json() as { name: string }[]).map((l) => l.name)).toContain(
      'friend-label',
    );
  });

  // Its own app: the calls above already spend the 5/min budget, which is the
  // rate limit doing its job.
  it('is a no-op on an empty account', async () => {
    const fresh = await createTestApp();
    try {
      const cookie = await fresh.signUp('empty-purge@example.com', 'Empty');
      const res = await fresh.app.inject({
        method: 'POST',
        url: '/api/notes/delete-all',
        headers: { cookie },
        payload: { confirm: 'delete-all-notes' },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ deleted: 0, left: 0, labels: 0 });
    } finally {
      await fresh.close();
    }
  });

  // Its own app, for the same rate-limit reason.
  it('takes my reminders on notes I leave and the files of notes I own', async () => {
    const app = await createTestApp();
    try {
      const me = await app.signUp('reminded-purge@example.com', 'Me');
      const owner = await app.signUp('owner-of-shared@example.com', 'Owner');
      const call = (method: 'GET' | 'POST' | 'PUT', url: string, as: string, payload?: object) =>
        app.app.inject({ method, url, headers: { cookie: as }, ...(payload ? { payload } : {}) });

      const shared = (
        await call('POST', '/api/notes', owner, {
          title: 'Their errand',
          bodyHtml: '<p>their words</p>',
        })
      ).json() as FullNote;
      const invite = await call('POST', `/api/notes/${shared.id}/collaborators`, owner, {
        email: 'reminded-purge@example.com',
      });
      expect(invite.statusCode).toBe(201);
      const myId = (invite.json() as { userId: string }).userId;
      const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const remind = await call('PUT', `/api/notes/${shared.id}/reminder`, me, {
        timezone: 'UTC',
        remindAt: soon,
      });
      expect(remind.statusCode).toBe(200);
      // The owner's own reminder on the same note is theirs, and stays.
      await call('PUT', `/api/notes/${shared.id}/reminder`, owner, {
        timezone: 'UTC',
        remindAt: soon,
      });
      const feedUrl = ((await call('POST', '/api/calendar/token', me)).json() as { url: string })
        .url;

      const mine = (
        await call('POST', '/api/notes', me, { title: 'With a photo' })
      ).json() as FullNote;
      const png = await sharp({
        create: { width: 32, height: 32, channels: 3, background: { r: 1, g: 2, b: 3 } },
      })
        .png()
        .toBuffer();
      const boundary = '----purgeboundary';
      const upload = await app.app.inject({
        method: 'POST',
        url: `/api/notes/${mine.id}/attachments`,
        headers: {
          cookie: me,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        payload: Buffer.concat([
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`,
          ),
          png,
          Buffer.from(`\r\n--${boundary}--\r\n`),
        ]),
      });
      expect(upload.statusCode).toBe(201);
      const [file] = await app.db
        .select({ storageKey: attachments.storageKey, thumbKey: attachments.thumbKey })
        .from(attachments)
        .where(eq(attachments.noteId, mine.id));
      expect(file && (await app.storage.exists('attachments', file.storageKey))).toBe(true);

      const res = await call('POST', '/api/notes/delete-all', me, { confirm: 'delete-all-notes' });
      expect(res.json()).toEqual({ deleted: 1, left: 1, labels: 0 });

      const left = await app.db.select().from(reminders).where(eq(reminders.userId, myId));
      expect(left).toEqual([]);
      const theirs = await app.db.select().from(reminders).where(eq(reminders.noteId, shared.id));
      expect(theirs).toHaveLength(1);
      const feed = await app.app.inject({ method: 'GET', url: new URL(feedUrl).pathname });
      expect(feed.body).not.toContain('Their errand');

      expect(await app.storage.exists('attachments', file?.storageKey ?? '')).toBe(false);
      if (file?.thumbKey) expect(await app.storage.exists('thumbs', file.thumbKey)).toBe(false);
    } finally {
      await app.close();
    }
  });
});
