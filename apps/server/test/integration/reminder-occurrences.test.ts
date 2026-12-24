import type { ApiTokenWithSecret, FullNote, Occurrences } from '@openkeep/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noteMembers } from '../../src/db/schema/notes.js';
import { reminders } from '../../src/db/schema/reminders.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const NY = 'America/New_York';

describe('GET /api/reminders/occurrences', () => {
  let t: TestApp;
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    t = await createTestApp();
    alice = await t.signUp('occ-alice@example.com', 'Alice');
    bob = await t.signUp('occ-bob@example.com', 'Bob');
  });
  afterAll(async () => {
    await t.close();
  });

  const createNote = async (cookie: string, title: string) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: { title },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as FullNote;
  };

  const setReminder = async (
    cookie: string,
    noteId: string,
    body: { remindAt: string; allDay?: boolean; rrule?: string; timezone?: string },
  ) => {
    const res = await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${noteId}/reminder`,
      headers: { cookie },
      payload: { timezone: NY, ...body },
    });
    expect(res.statusCode).toBe(200);
  };

  /** Occurrences of one note, so a rule from an earlier case cannot colour the answer. */
  const forNote = async (cookie: string, noteId: string, from: string, to: string) =>
    (await occurrences(cookie, from, to)).occurrences.filter((o) => o.noteId === noteId);

  const occurrences = async (cookie: string, from: string, to: string) => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/reminders/occurrences?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    return res.json() as Occurrences;
  };

  it('requires a session', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/reminders/occurrences?from=2026-03-01T00:00:00.000Z&to=2026-04-01T00:00:00.000Z',
    });
    expect(res.statusCode).toBe(401);
  });

  it('expands a weekly rule and lists a one-time reminder, in time order', async () => {
    const weekly = await createNote(alice, 'Weekly review');
    const once = await createNote(alice, 'Dentist');
    // Mondays 09:00 in New York, from before DST starts (Mar 8 2026).
    await setReminder(alice, weekly.id, {
      remindAt: '2026-03-02T14:00:00.000Z',
      rrule: 'FREQ=WEEKLY',
    });
    await setReminder(alice, once.id, { remindAt: '2026-03-11T18:30:00.000Z' });

    const res = await occurrences(alice, '2026-03-01T00:00:00.000Z', '2026-03-17T00:00:00.000Z');
    expect(res.truncated).toBe(false);
    expect(res.occurrences.map((o) => [o.noteId, o.at, o.recurring])).toEqual([
      [weekly.id, '2026-03-02T14:00:00.000Z', true], // EST
      [weekly.id, '2026-03-09T13:00:00.000Z', true], // EDT: still 09:00 on the wall
      [once.id, '2026-03-11T18:30:00.000Z', false],
      [weekly.id, '2026-03-16T13:00:00.000Z', true],
    ]);
    expect(res.occurrences.every((o) => !o.done && !o.snoozed)).toBe(true);
  });

  it('shows a snoozed reminder at its snoozed time', async () => {
    const note = await createNote(alice, 'Snoozed');
    await setReminder(alice, note.id, { remindAt: '2026-05-04T12:00:00.000Z' });
    const snooze = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/reminder/snooze`,
      headers: { cookie: alice },
      payload: { until: '2026-05-06T15:00:00.000Z' },
    });
    expect(snooze.statusCode).toBe(200);

    const res = await occurrences(alice, '2026-05-01T00:00:00.000Z', '2026-05-31T00:00:00.000Z');
    expect(res.occurrences.filter((o) => o.noteId === note.id)).toEqual([
      {
        noteId: note.id,
        at: '2026-05-06T15:00:00.000Z',
        day: null,
        done: false,
        completed: false,
        snoozed: true,
        recurring: false,
      },
    ]);
  });

  it('says which day a whole-day reminder is for, unless it is snoozed to an hour', async () => {
    const note = await createNote(alice, 'Rent');
    // Nine at night on the 4th and the 11th in New York: already the next day in UTC.
    await setReminder(alice, note.id, {
      remindAt: '2026-05-05T01:00:00.000Z',
      allDay: true,
      rrule: 'FREQ=WEEKLY;COUNT=2',
    });
    const days = async () =>
      (await forNote(alice, note.id, '2026-05-01T00:00:00.000Z', '2026-05-31T00:00:00.000Z')).map(
        (o) => o.day,
      );
    expect(await days()).toEqual(['2026-05-04', '2026-05-11']);

    const snooze = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/reminder/snooze`,
      headers: { cookie: alice },
      payload: { until: '2026-05-06T15:00:00.000Z' },
    });
    expect(snooze.statusCode).toBe(200);
    expect(await days()).toEqual([null, '2026-05-11']);
  });

  it('keeps a fired one-time reminder, marked done', async () => {
    const note = await createNote(alice, 'Fired');
    await setReminder(alice, note.id, { remindAt: '2026-06-02T12:00:00.000Z' });
    const [member] = await t.db
      .select({ userId: noteMembers.userId })
      .from(noteMembers)
      .where(eq(noteMembers.noteId, note.id));
    const userId = member!.userId;
    await t.db
      .update(reminders)
      .set({ done: true })
      .where(and(eq(reminders.noteId, note.id), eq(reminders.userId, userId)));

    const res = await occurrences(alice, '2026-06-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z');
    expect(res.occurrences.filter((o) => o.noteId === note.id)).toMatchObject([{ done: true }]);
  });

  it('leaves out trashed notes and templates, and returns them with a restore', async () => {
    const trashed = await createNote(alice, 'Trashed');
    const template = await createNote(alice, 'Template');
    for (const n of [trashed, template]) {
      await setReminder(alice, n.id, { remindAt: '2026-08-10T12:00:00.000Z' });
    }
    const trash = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${trashed.id}/trash`,
      headers: { cookie: alice },
    });
    expect(trash.statusCode).toBe(200);
    const asTemplate = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${template.id}/state`,
      headers: { cookie: alice },
      payload: { isTemplate: true },
    });
    expect(asTemplate.statusCode).toBe(200);

    const window = ['2026-08-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z'] as const;
    const ids = (await occurrences(alice, ...window)).occurrences.map((o) => o.noteId);
    expect(ids).not.toContain(trashed.id);
    expect(ids).not.toContain(template.id);

    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${trashed.id}/restore`,
      headers: { cookie: alice },
    });
    expect((await occurrences(alice, ...window)).occurrences.map((o) => o.noteId)).toContain(
      trashed.id,
    );
  });

  it('is private to the account: reminders are per user, even on a shared note', async () => {
    const shared = await createNote(alice, 'Shared plan');
    await setReminder(alice, shared.id, { remindAt: '2026-09-10T12:00:00.000Z' });
    const invite = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${shared.id}/collaborators`,
      headers: { cookie: alice },
      payload: { email: 'occ-bob@example.com' },
    });
    expect(invite.statusCode).toBe(201);
    const window = ['2026-09-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z'] as const;

    // Bob belongs to the note but has no reminder of his own.
    expect(await forNote(bob, shared.id, ...window)).toEqual([]);

    await setReminder(bob, shared.id, { remindAt: '2026-09-12T12:00:00.000Z' });
    expect((await forNote(bob, shared.id, ...window)).map((o) => o.at)).toEqual([
      '2026-09-12T12:00:00.000Z',
    ]);
    expect((await forNote(alice, shared.id, ...window)).map((o) => o.at)).toEqual([
      '2026-09-10T12:00:00.000Z',
    ]);
  });

  it('drops a reminder whose owner no longer belongs to the note', async () => {
    const note = await createNote(alice, 'Left behind');
    await setReminder(alice, note.id, { remindAt: '2026-10-10T12:00:00.000Z' });
    const window = ['2026-10-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'] as const;
    expect(await forNote(alice, note.id, ...window)).toHaveLength(1);

    const [member] = await t.db
      .select({ userId: noteMembers.userId })
      .from(noteMembers)
      .where(eq(noteMembers.noteId, note.id));
    const userId = member!.userId;
    // A stale row (the reminder outliving the membership) must not leak.
    await t.db
      .delete(noteMembers)
      .where(and(eq(noteMembers.noteId, note.id), eq(noteMembers.userId, userId)));
    expect(await forNote(alice, note.id, ...window)).toEqual([]);
  });

  it('answers a PAT as it does a session', async () => {
    const created = await t.app.inject({
      method: 'POST',
      url: '/api/tokens',
      headers: { cookie: bob },
      payload: { name: 'occurrences' },
    });
    const { token } = created.json() as ApiTokenWithSecret;
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/reminders/occurrences?from=2026-09-01T00:00:00.000Z&to=2026-10-01T00:00:00.000Z',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as Occurrences).occurrences.map((o) => o.at)).toEqual([
      '2026-09-12T12:00:00.000Z',
    ]);
  });

  it('flags a window that hit the per-reminder cap', async () => {
    const note = await createNote(bob, 'Every hour');
    await setReminder(bob, note.id, {
      remindAt: '2027-01-01T00:00:00.000Z',
      rrule: 'FREQ=HOURLY',
    });
    const res = await occurrences(bob, '2027-01-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z');
    expect(res.truncated).toBe(true);
    expect(res.occurrences.filter((o) => o.noteId === note.id)).toHaveLength(400);
  });

  it.each([
    ['a missing bound', 'from=2026-03-01T00:00:00.000Z'],
    ['a date without a time', 'from=2026-03-01&to=2026-04-01'],
    ['an end before the start', 'from=2026-04-01T00:00:00.000Z&to=2026-03-01T00:00:00.000Z'],
    ['an empty window', 'from=2026-03-01T00:00:00.000Z&to=2026-03-01T00:00:00.000Z'],
    ['a window over 100 days', 'from=2026-01-01T00:00:00.000Z&to=2026-06-01T00:00:00.000Z'],
  ])('rejects %s', async (_name, query) => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/reminders/occurrences?${query}`,
      headers: { cookie: alice },
    });
    expect(res.statusCode).toBe(400);
  });
});
