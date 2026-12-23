import type { FullNote } from '@openkeep/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noteMembers } from '../../src/db/schema/notes.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

describe('calendar feed', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('calendar@example.com', 'Cal');
  });
  afterAll(async () => {
    await t.close();
  });

  const noteWithReminder = async (
    title: string,
    reminder: { remindAt: string; allDay?: boolean; rrule?: string; timezone?: string },
  ) => {
    const created = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: { title, bodyHtml: `<p>${title} body</p>` },
    });
    const note = created.json() as FullNote;
    const res = await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}/reminder`,
      headers: { cookie },
      payload: { timezone: 'America/Fortaleza', ...reminder },
    });
    expect(res.statusCode).toBe(200);
    return note;
  };

  const tokenUrl = async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/calendar/token',
      headers: { cookie },
    });
    return (res.json() as { url: string | null }).url;
  };

  it('has no feed until one is asked for', async () => {
    expect(await tokenUrl()).toBeNull();
  });

  it('serves the reminders of the token holder as iCalendar', async () => {
    const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const note = await noteWithReminder('Water the plants', { remindAt: soon });

    const created = await t.app.inject({
      method: 'POST',
      url: '/api/calendar/token',
      headers: { cookie },
    });
    expect(created.statusCode).toBe(200);
    const url = (created.json() as { url: string }).url;
    expect(url).toMatch(/^http.*\/api\/calendar\/[A-Za-z0-9_-]+\.ics$/);
    // The GET now reports the same URL — it is stored, not one-shot.
    expect(await tokenUrl()).toBe(url);

    // No session: a calendar client has none, the path is the credential.
    const feed = await t.app.inject({ method: 'GET', url: new URL(url).pathname });
    expect(feed.statusCode).toBe(200);
    expect(feed.headers['content-type']).toContain('text/calendar');
    expect(feed.body).toContain('BEGIN:VCALENDAR');
    expect(feed.body).toContain('SUMMARY:Water the plants');
    expect(feed.body).toContain(`?note=${note.id}`);
    expect(feed.body).toContain('END:VCALENDAR');
  });

  it('expands recurrence into individual UTC events instead of an RRULE', async () => {
    const start = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await noteWithReminder('Daily standup', { remindAt: start, rrule: 'FREQ=DAILY;COUNT=5' });

    const url = await tokenUrl();
    if (!url) throw new Error('no feed');
    const feed = await t.app.inject({ method: 'GET', url: new URL(url).pathname });

    // Five occurrences, five VEVENTs, no RRULE line: the expansion is ours so
    // wall-clock time survives DST without shipping a VTIMEZONE.
    const events = feed.body.split('BEGIN:VEVENT').length - 1;
    expect(events).toBeGreaterThanOrEqual(6); // 5 daily + the earlier one-shot
    expect(feed.body).not.toContain('RRULE:');
    expect(feed.body.match(/SUMMARY:Daily standup/g)).toHaveLength(5);
  });

  it('gives a whole day to an all-day reminder, until it is snoozed to an hour', async () => {
    // 11 PM in Fortaleza is the next day in UTC: the date must be the reminder's own.
    const day = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const remindAt = new Date(`${day}T23:00:00-03:00`).toISOString();
    const note = await noteWithReminder('Birthday', { remindAt, allDay: true });
    const url = await tokenUrl();
    if (!url) throw new Error('no feed');
    const event = async () => {
      const feed = await t.app.inject({ method: 'GET', url: new URL(url).pathname });
      return feed.body.split('BEGIN:VEVENT').find((e) => e.includes('SUMMARY:Birthday'));
    };
    expect(await event()).toContain(`DTSTART;VALUE=DATE:${day.replaceAll('-', '')}\r\n`);
    expect(await event()).not.toContain('DURATION');

    const until = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const snooze = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/reminder/snooze`,
      headers: { cookie },
      payload: { until },
    });
    expect(snooze.statusCode).toBe(200);
    expect(await event()).toContain('DURATION:PT30M');
    expect(await event()).not.toContain('VALUE=DATE');
  });

  it('rotating the token breaks the old URL', async () => {
    const before = await tokenUrl();
    if (!before) throw new Error('no feed');
    const rotated = await t.app.inject({
      method: 'POST',
      url: '/api/calendar/token',
      headers: { cookie },
    });
    const after = (rotated.json() as { url: string }).url;
    expect(after).not.toBe(before);

    const old = await t.app.inject({ method: 'GET', url: new URL(before).pathname });
    expect(old.statusCode).toBe(404);
    const fresh = await t.app.inject({ method: 'GET', url: new URL(after).pathname });
    expect(fresh.statusCode).toBe(200);
  });

  it('revoking leaves nothing to subscribe to', async () => {
    const url = await tokenUrl();
    if (!url) throw new Error('no feed');
    const del = await t.app.inject({
      method: 'DELETE',
      url: '/api/calendar/token',
      headers: { cookie },
    });
    expect(del.statusCode).toBe(204);
    expect(await tokenUrl()).toBeNull();
    const gone = await t.app.inject({ method: 'GET', url: new URL(url).pathname });
    expect(gone.statusCode).toBe(404);
  });

  it('rejects a malformed token the same way as an unknown one', async () => {
    // A token of the wrong shape never reaches the lookup: the path schema
    // refuses it as a 400, while a well-formed unknown one is the 404 below.
    // Neither says whether the token ever existed.
    for (const shape of ['not a token', 'short', `${'A'.repeat(65)}`, 'bad!chars-in-token-0123']) {
      const bad = await t.app.inject({
        method: 'GET',
        url: `/api/calendar/${encodeURIComponent(shape)}.ics`,
      });
      expect(bad.statusCode, shape).toBe(400);
    }
    const unknown = await t.app.inject({
      method: 'GET',
      url: '/api/calendar/AAAAAAAAAAAAAAAAAAAAAAAA.ics',
    });
    expect(unknown.statusCode).toBe(404);
  });

  const freshFeed = async (as: string = cookie) => {
    const created = await t.app.inject({
      method: 'POST',
      url: '/api/calendar/token',
      headers: { cookie: as },
    });
    const url = (created.json() as { url: string }).url;
    const feed = await t.app.inject({ method: 'GET', url: new URL(url).pathname });
    expect(feed.statusCode).toBe(200);
    return feed.body;
  };

  it("keeps a protected note's words out of the feed, but not its time", async () => {
    const soon = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const note = await noteWithReminder('Bank PIN 4321', { remindAt: soon });
    const lock = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/lock`,
      headers: { cookie },
    });
    expect(lock.statusCode).toBe(200);

    const body = await freshFeed();
    // The event is still there, under the neutral title Google Tasks gets,
    // with no description: a calendar app has no way to reveal anything.
    expect(body).toContain(`?note=${note.id}`);
    expect(body).toContain('SUMMARY:Protected note');
    // Not "4321" alone: the feed's random ids can hold those digits.
    expect(body).not.toContain('PIN');
  });

  it("shows only the holder's reminders, and none on a trashed note", async () => {
    const otherCookie = await t.signUp('calendar-other@example.com', 'Other');
    const soon = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
    const theirs = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: otherCookie },
      payload: { title: 'Somebody else entirely' },
    });
    const theirNote = theirs.json() as FullNote;
    await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${theirNote.id}/reminder`,
      headers: { cookie: otherCookie },
      payload: { timezone: 'UTC', remindAt: soon },
    });
    const trashed = await noteWithReminder('Binned errand', { remindAt: soon });
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${trashed.id}/trash`,
      headers: { cookie },
    });

    const body = await freshFeed();
    expect(body).not.toContain('Somebody else entirely');
    expect(body).not.toContain('Binned errand');
    expect(await freshFeed(otherCookie)).toContain('SUMMARY:Somebody else entirely');
  });

  it('leaves out a reminder on a note the holder no longer belongs to', async () => {
    const ownerCookie = await t.signUp('calendar-owner@example.com', 'Owner');
    const shared = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: ownerCookie },
      payload: { title: 'Their shared plan', bodyHtml: '<p>secret agenda</p>' },
    });
    const note = shared.json() as FullNote;
    const invite = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/collaborators`,
      headers: { cookie: ownerCookie },
      payload: { email: 'calendar@example.com' },
    });
    expect(invite.statusCode).toBeLessThan(300);
    const myId = (invite.json() as { userId: string }).userId;
    const soon = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    expect(
      (
        await t.app.inject({
          method: 'PUT',
          url: `/api/notes/${note.id}/reminder`,
          headers: { cookie },
          payload: { timezone: 'UTC', remindAt: soon },
        })
      ).statusCode,
    ).toBe(200);
    expect(await freshFeed()).toContain('SUMMARY:Their shared plan');

    // Whatever removed the membership, a reminder row left behind must not
    // keep publishing the owner's words in this account's calendar.
    await t.db
      .delete(noteMembers)
      .where(and(eq(noteMembers.noteId, note.id), eq(noteMembers.userId, myId)));
    const body = await freshFeed();
    expect(body).not.toContain('Their shared plan');
    expect(body).not.toContain('secret agenda');
  });

  it('needs a session to manage the token', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/calendar/token' });
    expect(res.statusCode).toBe(401);
  });

  describe('the window and the shape of what it projects', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const stamp = (d: Date) =>
      d
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}/, '');
    let own: string;

    beforeAll(async () => {
      own = await t.signUp('calendar-window@example.com', 'Window');
    });

    const remind = async (
      title: string,
      reminder: { remindAt: string; rrule?: string },
    ): Promise<FullNote> => {
      const created = await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: own },
        payload: { title },
      });
      const note = created.json() as FullNote;
      const res = await t.app.inject({
        method: 'PUT',
        url: `/api/notes/${note.id}/reminder`,
        headers: { cookie: own },
        payload: { timezone: 'UTC', ...reminder },
      });
      expect(res.statusCode, res.body).toBe(200);
      return note;
    };

    it('reaches 30 days back and 365 days ahead, and no further', async () => {
      const now = Date.now();
      await remind('Edge past, in', { remindAt: new Date(now - 25 * DAY).toISOString() });
      await remind('Edge past, out', { remindAt: new Date(now - 60 * DAY).toISOString() });
      await remind('Edge future, in', { remindAt: new Date(now + 300 * DAY).toISOString() });
      await remind('Edge future, out', { remindAt: new Date(now + 400 * DAY).toISOString() });

      const body = await freshFeed(own);
      expect(body).toContain('SUMMARY:Edge past\\, in');
      expect(body).toContain('SUMMARY:Edge future\\, in');
      expect(body).not.toContain('Edge past\\, out');
      expect(body).not.toContain('Edge future\\, out');
    });

    it('shows a snoozed reminder where it will actually fire', async () => {
      const now = Date.now();
      const originalAt = new Date(now + 3 * 60 * 60 * 1000);
      const snoozedTo = new Date(now + 26 * 60 * 60 * 1000);
      const note = await remind('Snoozed one', { remindAt: originalAt.toISOString() });
      const snooze = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/reminder/snooze`,
        headers: { cookie: own },
        payload: { until: snoozedTo.toISOString() },
      });
      expect(snooze.statusCode, snooze.body).toBe(200);

      const body = await freshFeed(own);
      const block = body.split('BEGIN:VEVENT').find((b) => b.includes('SUMMARY:Snoozed one'));
      expect(block).toBeDefined();
      expect(block).toContain(`DTSTART:${stamp(snoozedTo)}`);
      expect(block).not.toContain(stamp(originalAt));
    });

    it('expands a recurrence into plain events and stops at 366 per rule', async () => {
      const start = new Date(Date.now() - 20 * DAY);
      await remind('Every day', { remindAt: start.toISOString(), rrule: 'FREQ=DAILY' });

      const body = await freshFeed(own);
      expect(body).not.toContain('RRULE:');
      const mine = body.split('BEGIN:VEVENT').filter((b) => b.includes('SUMMARY:Every day'));
      // 20 days back + 365 ahead is ~386 daily slots; the ceiling is 366.
      expect(mine).toHaveLength(366);
    });

    it('skips a rule the expander refuses instead of failing the whole feed', async () => {
      const note = await remind('Broken rule', {
        remindAt: new Date(Date.now() + DAY).toISOString(),
        rrule: 'FREQ=DAILY;COUNT=3',
      });
      // A rule that was valid when stored and no longer parses (hand edit).
      await t.db.execute(
        sql`update reminders set rrule = 'FREQ=NOPE;;' where note_id = ${note.id}`,
      );
      const body = await freshFeed(own);
      expect(body).toContain('BEGIN:VCALENDAR');
      expect(body).not.toContain('SUMMARY:Broken rule');
      expect(body).toContain('SUMMARY:Every day');
    });
  });

  describe('the feed token stays out of settings', () => {
    it('never shows up in GET /api/settings, and PATCH cannot set it', async () => {
      const mine = await t.signUp('calendar-settings@example.com', 'Settings');
      const created = await t.app.inject({
        method: 'POST',
        url: '/api/calendar/token',
        headers: { cookie: mine },
      });
      const url = (created.json() as { url: string }).url;
      const token = /\/api\/calendar\/([A-Za-z0-9_-]+)\.ics$/.exec(url)?.[1] ?? '';
      expect(token).not.toBe('');

      const get = await t.app.inject({
        method: 'GET',
        url: '/api/settings',
        headers: { cookie: mine },
      });
      expect(get.statusCode).toBe(200);
      expect(get.body).not.toContain(token);
      expect(get.body.toLowerCase()).not.toContain('calendartoken');
      expect(Object.keys(get.json())).not.toContain('calendarToken');

      // Asking to overwrite it is either refused or ignored — never obeyed.
      const patch = await t.app.inject({
        method: 'PATCH',
        url: '/api/settings',
        headers: { cookie: mine },
        payload: { calendarToken: 'AAAAAAAAAAAAAAAAAAAAAAAA' },
      });
      expect(patch.body).not.toContain(token);
      expect(patch.body).not.toContain('AAAAAAAAAAAAAAAAAAAAAAAA');
      const still = await t.app.inject({ method: 'GET', url: new URL(url).pathname });
      expect(still.statusCode).toBe(200);
      const planted = await t.app.inject({
        method: 'GET',
        url: '/api/calendar/AAAAAAAAAAAAAAAAAAAAAAAA.ics',
      });
      expect(planted.statusCode).toBe(404);
    });
  });
});

describe('calendar feed rate limit', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  it('allows 30 lookups a minute per client, then answers 429', async () => {
    const ip = { 'x-forwarded-for': '203.0.113.50' };
    const url = '/api/calendar/AAAAAAAAAAAAAAAAAAAAAAAA.ics';
    for (let i = 0; i < 30; i++) {
      const ok = await t.app.inject({ method: 'GET', url, headers: ip });
      expect(ok.statusCode).toBe(404);
    }
    const limited = await t.app.inject({ method: 'GET', url, headers: ip });
    expect(limited.statusCode).toBe(429);
    // Another client is not punished for it.
    const other = await t.app.inject({
      method: 'GET',
      url,
      headers: { 'x-forwarded-for': '203.0.113.51' },
    });
    expect(other.statusCode).toBe(404);
  });
});
