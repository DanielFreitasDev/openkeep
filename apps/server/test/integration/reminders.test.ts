import type { FullNote, Occurrences, Reminder } from '@openkeep/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noteMembers } from '../../src/db/schema/notes.js';
import { reminders } from '../../src/db/schema/reminders.js';
import { fireDueReminders, fireReminderFollowUps } from '../../src/modules/reminders/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const TZ = 'America/Fortaleza';

describe('reminders', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('rem@example.com', 'Rem');
  });
  afterAll(async () => {
    await t.close();
  });

  const createNote = async (title: string) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: { title },
    });
    return res.json() as FullNote;
  };

  const setReminder = async (noteId: string, body: Record<string, unknown>) =>
    t.app.inject({
      method: 'PUT',
      url: `/api/notes/${noteId}/reminder`,
      headers: { cookie },
      payload: body,
    });

  /** The reminder as the note list hands it out. */
  const reminderOf = async (noteId: string) => {
    const list = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
    return (list.json() as FullNote[]).find((n) => n.id === noteId)?.reminder;
  };

  const act = (noteId: string, action: 'complete' | 'snooze', payload = {}) =>
    t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/reminder/${action}`,
      headers: { cookie },
      payload,
    });

  it('sets, reads (in FullNote), updates and deletes a reminder', async () => {
    const note = await createNote('Remind me');
    const at = new Date(Date.now() + 3600_000).toISOString();

    const set = await setReminder(note.id, { remindAt: at, timezone: TZ });
    expect(set.statusCode).toBe(200);
    expect((set.json() as Reminder).remindAt).toBe(at);

    const list = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
    const full = (list.json() as FullNote[]).find((n) => n.id === note.id);
    expect(full?.reminder?.remindAt).toBe(at);
    expect(full?.reminder?.rrule).toBeNull();

    const recur = await setReminder(note.id, { remindAt: at, timezone: TZ, rrule: 'FREQ=DAILY' });
    expect((recur.json() as Reminder).rrule).toBe('FREQ=DAILY');

    const del = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}/reminder`,
      headers: { cookie },
    });
    expect(del.statusCode).toBe(204);
  });

  it('keeps a reminder for the whole day as one, and forgets it when a time is set', async () => {
    const note = await createNote('Whole day');
    const at = new Date(Date.now() + 86_400_000).toISOString();
    const set = await setReminder(note.id, { remindAt: at, timezone: TZ, allDay: true });
    expect(set.json()).toMatchObject({ remindAt: at, allDay: true });
    expect(await reminderOf(note.id)).toMatchObject({ remindAt: at, allDay: true });

    // What a client that has never heard of it sends is a reminder with a time.
    const timed = await setReminder(note.id, { remindAt: at, timezone: TZ });
    expect((timed.json() as Reminder).allDay).toBe(false);
    expect((await reminderOf(note.id))?.allDay).toBe(false);
  });

  it('starts on the first day its rule falls on', async () => {
    const note = await createNote('Mondays');
    // 24 December 2026 is a Thursday; 10:00 in Fortaleza.
    const set = await setReminder(note.id, {
      remindAt: '2026-12-24T13:00:00.000Z',
      timezone: TZ,
      rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
    });
    // The weeks are counted from the day it was set on, as Keep counts them.
    expect((set.json() as Reminder).remindAt).toBe('2027-01-04T13:00:00.000Z');
  });

  it('rejects bad timezones and rules', async () => {
    const note = await createNote('Bad inputs');
    const badTz = await setReminder(note.id, {
      remindAt: new Date().toISOString(),
      timezone: 'Mars/Olympus',
    });
    expect(badTz.statusCode).toBe(400);
    const badRule = await setReminder(note.id, {
      remindAt: new Date().toISOString(),
      timezone: TZ,
      rrule: 'FREQ=SOMETIMES',
    });
    expect(badRule.statusCode).toBe(400);
  });

  it('one-shot fire marks done; recurring advances past now', async () => {
    const oneShot = await createNote('One shot');
    const recurring = await createNote('Recurring');
    const past = new Date(Date.now() - 60_000).toISOString();

    await setReminder(oneShot.id, { remindAt: past, timezone: TZ });
    await setReminder(recurring.id, { remindAt: past, timezone: TZ, rrule: 'FREQ=DAILY' });

    const fired = await fireDueReminders(t.db);
    const firedIds = fired.map((f) => f.noteId);
    expect(firedIds).toContain(oneShot.id);
    expect(firedIds).toContain(recurring.id);

    const list = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
    const notes = list.json() as FullNote[];
    const one = notes.find((n) => n.id === oneShot.id)!;
    const rec = notes.find((n) => n.id === recurring.id)!;
    expect(one.reminder?.done).toBe(true);
    expect(rec.reminder?.done).toBe(false);
    expect(new Date(rec.reminder!.remindAt).getTime()).toBeGreaterThan(Date.now());

    // Second pass fires nothing (no double fire).
    const again = await fireDueReminders(t.db);
    expect(again.map((f) => f.noteId)).not.toContain(oneShot.id);
    expect(again.map((f) => f.noteId)).not.toContain(recurring.id);
  });

  it('snooze defers firing until the snooze time', async () => {
    const note = await createNote('Snoozed');
    const past = new Date(Date.now() - 60_000).toISOString();
    await setReminder(note.id, { remindAt: past, timezone: TZ });

    const until = new Date(Date.now() + 3600_000);
    const snooze = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/reminder/snooze`,
      headers: { cookie },
      payload: { until: until.toISOString() },
    });
    expect(snooze.statusCode).toBe(200);

    const fired = await fireDueReminders(t.db);
    expect(fired.map((f) => f.noteId)).not.toContain(note.id);

    const late = await fireDueReminders(t.db, new Date(until.getTime() + 1000));
    expect(late.map((f) => f.noteId)).toContain(note.id);
  });

  describe('completing one', () => {
    const MIN = 60_000;
    const DAY = 86_400_000;
    const now = Math.floor(Date.now() / 1000) * 1000;
    const iso = (at: number) => new Date(at).toISOString();

    it('is for good when it will not ring again', async () => {
      const note = await createNote('Pay the rent');
      await setReminder(note.id, { remindAt: iso(now - MIN), timezone: TZ });
      await fireDueReminders(t.db);
      // Rung is not done with: that takes the person.
      expect(await reminderOf(note.id)).toMatchObject({
        done: true,
        rangAt: iso(now - MIN),
        completedAt: null,
      });

      const res = await act(note.id, 'complete');
      expect(res.statusCode, res.body).toBe(200);
      const first = res.json() as Reminder;
      expect(first).toMatchObject({ done: true, rangAt: iso(now - MIN), remindAt: iso(now - MIN) });
      expect(first.completedAt).not.toBeNull();
      expect(await reminderOf(note.id)).toEqual(first);

      // Asked again, it was still completed when it was.
      expect((await act(note.id, 'complete')).json()).toEqual(first);

      const day = await t.app.inject({
        method: 'GET',
        url: `/api/reminders/occurrences?from=${iso(now - 2 * MIN)}&to=${iso(now)}`,
        headers: { cookie },
      });
      expect(
        (day.json() as Occurrences).occurrences.filter((o) => o.noteId === note.id),
      ).toMatchObject([{ done: true, completed: true }]);
    });

    it('calls off one that has not rung yet, and its second notice', async () => {
      const note = await createNote('Done early');
      await setReminder(note.id, { remindAt: iso(now + DAY), timezone: TZ });
      expect((await act(note.id, 'complete')).json()).toMatchObject({
        done: true,
        remindAt: iso(now + DAY),
      });
      const fired = await fireDueReminders(t.db, new Date(now + 2 * DAY));
      expect(fired.map((f) => f.noteId)).not.toContain(note.id);
    });

    it('sends a repeating one on to its next time, which it showed only from then on', async () => {
      const note = await createNote('Water the plants');
      await setReminder(note.id, {
        remindAt: iso(now - MIN),
        timezone: TZ,
        rrule: 'FREQ=DAILY',
      });
      await fireDueReminders(t.db);
      const next = iso(now - MIN + DAY);
      expect(await reminderOf(note.id)).toMatchObject({
        done: false,
        rangAt: iso(now - MIN),
        remindAt: next,
      });

      expect((await act(note.id, 'complete')).json()).toMatchObject({
        done: false,
        rangAt: null,
        remindAt: next,
        completedAt: null,
      });
      // There is nothing more to be through with until it rings again.
      expect((await act(note.id, 'complete')).json()).toMatchObject({ remindAt: next });
      const again = await fireDueReminders(t.db, new Date(now + DAY));
      expect(again.map((f) => f.noteId)).toContain(note.id);
    });

    it('does not wait for the job to notice that the time has come', async () => {
      const note = await createNote('Quick hands');
      await setReminder(note.id, { remindAt: iso(now - MIN), timezone: TZ, rrule: 'FREQ=DAILY' });
      expect((await act(note.id, 'complete')).json()).toMatchObject({
        remindAt: iso(now - MIN + DAY),
        done: false,
      });
    });

    it('finishes a repeating one after its last time', async () => {
      const note = await createNote('Three pills');
      await setReminder(note.id, {
        remindAt: iso(now - MIN),
        timezone: TZ,
        rrule: 'FREQ=DAILY;COUNT=2',
      });
      await fireDueReminders(t.db, new Date(now + DAY));
      expect(await reminderOf(note.id)).toMatchObject({ done: true, completedAt: null });
      expect((await act(note.id, 'complete')).json()).toMatchObject({ done: true });
      expect((await reminderOf(note.id))?.completedAt).not.toBeNull();
    });

    it('leaves its last time a second notice of its own', async () => {
      const note = await createNote('Last of two');
      await setReminder(note.id, {
        remindAt: iso(now - MIN),
        timezone: TZ,
        rrule: 'FREQ=DAILY;COUNT=2',
      });
      await fireDueReminders(t.db);
      await t.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/reminder/dismiss`,
        headers: { cookie },
      });
      await fireDueReminders(t.db, new Date(now + DAY));
      const again = await fireReminderFollowUps(t.db, new Date(now + 2 * DAY));
      expect(again).toContainEqual(expect.objectContaining({ noteId: note.id, followUp: true }));
    });

    it('is undone by a new time or by putting it off', async () => {
      const note = await createNote('Not yet after all');
      const open = { done: false, rangAt: null, completedAt: null };
      await setReminder(note.id, { remindAt: iso(now - MIN), timezone: TZ });
      await fireDueReminders(t.db);
      await act(note.id, 'complete');
      const later = await act(note.id, 'snooze', { until: iso(now + MIN) });
      expect(later.json()).toMatchObject({ ...open, snoozedUntil: iso(now + MIN) });

      await fireDueReminders(t.db, new Date(now + 2 * MIN));
      // It rang when it was put off to, and that is the time that is shown.
      expect(await reminderOf(note.id)).toMatchObject({
        rangAt: iso(now + MIN),
        remindAt: iso(now - MIN),
      });
      await act(note.id, 'complete');
      const anew = await setReminder(note.id, { remindAt: iso(now + DAY), timezone: TZ });
      expect(anew.json()).toMatchObject({ ...open, remindAt: iso(now + DAY) });
    });

    it('is the person’s own, and needs a reminder', async () => {
      const note = await createNote('Nothing set');
      expect((await act(note.id, 'complete')).statusCode).toBe(404);
      const stranger = await t.signUp('rem-stranger@example.com', 'Stranger');
      const res = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/reminder/complete`,
        headers: { cookie: stranger },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  it('dismiss stamps acknowledgedAt', async () => {
    const note = await createNote('Dismiss me');
    await setReminder(note.id, { remindAt: new Date().toISOString(), timezone: TZ });
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/reminder/dismiss`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(204);
    const [row] = await t.db
      .select()
      .from(reminders)
      .where(and(eq(reminders.noteId, note.id)));
    expect(row?.acknowledgedAt).not.toBeNull();
  });

  it('reminders are per-user on shared notes (isolation)', async () => {
    const other = await t.signUp('rem-other@example.com', 'Other');
    const note = await createNote('Shared reminder');

    const session = await t.app.inject({
      method: 'GET',
      url: '/api/auth/get-session',
      headers: { cookie: other },
    });
    const otherId = session.json().user.id as string;
    await t.db.insert(noteMembers).values({
      noteId: note.id,
      userId: otherId,
      role: 'collaborator',
      position: 'zz',
    });

    // Collaborator sets THEIR reminder.
    const set = await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}/reminder`,
      headers: { cookie: other },
      payload: { remindAt: new Date(Date.now() + 3600_000).toISOString(), timezone: TZ },
    });
    expect(set.statusCode).toBe(200);

    // Owner sees NO reminder on the note.
    const list = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
    const mine = (list.json() as FullNote[]).find((n) => n.id === note.id);
    expect(mine?.reminder).toBeNull();
  });

  it('search type=reminder finds notes with my reminder', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/search?type=reminder',
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    const titles = (res.json() as FullNote[]).map((n) => n.title);
    // 'Remind me' deleted its reminder in the first test; these still have one.
    expect(titles).toContain('Snoozed');
    expect(titles).toContain('One shot');
    expect(titles).not.toContain('Remind me');
  });

  it('push subscription CRUD', async () => {
    const sub = {
      endpoint: 'https://push.example.com/ep/123',
      keys: { p256dh: 'k'.repeat(20), auth: 'a'.repeat(10) },
    };
    const add = await t.app.inject({
      method: 'POST',
      url: '/api/push/subscriptions',
      headers: { cookie },
      payload: sub,
    });
    expect(add.statusCode).toBe(204);

    const del = await t.app.inject({
      method: 'DELETE',
      url: '/api/push/subscriptions',
      headers: { cookie },
      payload: { endpoint: sub.endpoint },
    });
    expect(del.statusCode).toBe(204);
  });
});
