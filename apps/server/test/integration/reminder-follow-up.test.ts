import type { FullNote } from '@openkeep/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireRemindersJob } from '../../src/jobs/index.js';
import type { FiredReminder } from '../../src/modules/reminders/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/**
 * REM-04: Keep notifies at the due time and again 24 hours later (Help Center
 * 3187168). The clock is injected: every pass of the worker gets its own
 * `now`, so a day passes in one line.
 */

const TZ = 'America/Fortaleza';
const HOUR = 3600_000;
const DAY = 24 * HOUR;

describe('reminder follow-up (second notice after 24 hours)', () => {
  let t: TestApp;
  let cookie: string;
  let friendCookie: string;
  /** A fixed moment well away from the wall clock, so nothing else fires in between. */
  let base: number;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('follow@example.com', 'Follow');
    friendCookie = await t.signUp('friend-follow@example.com', 'Friend');
    base = Date.UTC(2031, 0, 6, 9, 0, 0);
  });
  afterAll(async () => {
    await t.close();
  });

  let seq = 0;
  /** Each test takes its own day so passes for one test cannot touch another's reminders. */
  const day = () => base + seq++ * 30 * DAY;

  const createNote = async (title: string, as = cookie) =>
    (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: as },
        payload: { title },
      })
    ).json() as FullNote;

  const setReminder = (noteId: string, at: number, rrule?: string, as = cookie) =>
    t.app.inject({
      method: 'PUT',
      url: `/api/notes/${noteId}/reminder`,
      headers: { cookie: as },
      payload: { remindAt: new Date(at).toISOString(), timezone: TZ, ...(rrule ? { rrule } : {}) },
    });

  /** One worker pass at a fake `now`; returns what it announced for `noteId`. */
  const pass = async (now: number, noteId: string) => {
    const publishToUsers = vi.fn();
    const push = vi.fn(async (_fired: FiredReminder[]) => {});
    const fired = await fireRemindersJob(t.db, new Date(now), { publishToUsers }, push);
    const mine = fired.filter((f) => f.noteId === noteId);
    const published = publishToUsers.mock.calls.filter(
      ([, event]) => (event as { payload: { noteId: string } }).payload.noteId === noteId,
    );
    return { mine, published, push };
  };

  it('notifies again once, a day after the due time', async () => {
    const T = day();
    const note = await createNote('Pay the rent');
    await setReminder(note.id, T);

    const first = await pass(T + 1000, note.id);
    expect(first.mine).toHaveLength(1);
    expect(first.mine[0]!.followUp).toBeUndefined();

    expect((await pass(T + DAY - 60_000, note.id)).mine).toHaveLength(0);

    const second = await pass(T + DAY + 1000, note.id);
    expect(second.mine).toHaveLength(1);
    expect(second.mine[0]).toMatchObject({ followUp: true, noteTitle: 'Pay the rent' });
    expect(second.mine[0]!.remindAt.getTime()).toBe(T);
    // Told to the person's open apps, like the first notice, and handed to push.
    expect(second.published).toHaveLength(1);
    expect(second.published[0]![0]).toEqual([second.mine[0]!.userId]);
    expect(second.published[0]![1]).toMatchObject({
      type: 'reminder.fired',
      payload: { noteId: note.id, remindAt: new Date(T).toISOString() },
    });
    expect(second.push).toHaveBeenCalledTimes(1);

    // Once: later passes send nothing more.
    expect((await pass(T + DAY + HOUR, note.id)).mine).toHaveLength(0);
    expect((await pass(T + 3 * DAY, note.id)).mine).toHaveLength(0);
  });

  it('is called off once the reminder is dismissed', async () => {
    const T = day();
    const note = await createNote('Dismissed');
    await setReminder(note.id, T);
    await pass(T + 1000, note.id);
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/reminder/dismiss`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(204);
    expect((await pass(T + DAY + 1000, note.id)).mine).toHaveLength(0);
  });

  it('is called off by editing, snoozing or deleting the reminder', async () => {
    const T = day();
    const edited = await createNote('Edited');
    const snoozed = await createNote('Snoozed');
    const deleted = await createNote('Deleted');
    for (const n of [edited, snoozed, deleted]) await setReminder(n.id, T);
    await pass(T + 1000, edited.id);

    // Moved far into the future: the old occurrence's second notice is gone.
    await setReminder(edited.id, T + 20 * DAY);
    const until = T + 2 * HOUR;
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${snoozed.id}/reminder/snooze`,
      headers: { cookie },
      payload: { until: new Date(until).toISOString() },
    });
    await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${deleted.id}/reminder`,
      headers: { cookie },
    });

    expect((await pass(T + DAY + 1000, edited.id)).mine).toHaveLength(0);
    expect((await pass(T + DAY + 1000, deleted.id)).mine).toHaveLength(0);
    // The snoozed occurrence fired at `until` (in the pass above) and follows up a day after that.
    const late = await pass(until + DAY + 1000, snoozed.id);
    expect(late.mine).toHaveLength(1);
    expect(late.mine[0]!.remindAt.getTime()).toBe(until);
  });

  it('nothing for a note in the trash', async () => {
    const T = day();
    const note = await createNote('Trashed');
    await setReminder(note.id, T);
    await pass(T + 1000, note.id);
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/trash`,
      headers: { cookie },
    });
    expect((await pass(T + DAY + 1000, note.id)).mine).toHaveLength(0);
  });

  it('a daily reminder is followed by its next occurrence, not by a second notice', async () => {
    const T = day();
    const note = await createNote('Daily');
    await setReminder(note.id, T, 'FREQ=DAILY');
    await pass(T + 1000, note.id);
    const next = await pass(T + DAY + 1000, note.id);
    expect(next.mine).toHaveLength(1);
    expect(next.mine[0]!.followUp).toBeUndefined();
  });

  it('a weekly reminder still gets its second notice', async () => {
    const T = day();
    const note = await createNote('Weekly');
    await setReminder(note.id, T, 'FREQ=WEEKLY');
    await pass(T + 1000, note.id);
    const second = await pass(T + DAY + 1000, note.id);
    expect(second.mine.map((f) => f.followUp)).toEqual([true]);
  });

  it('a fire that came more than a day late does not repeat itself', async () => {
    const T = day();
    const note = await createNote('Late');
    await setReminder(note.id, T);
    const first = await pass(T + DAY + HOUR, note.id);
    expect(first.mine).toHaveLength(1);
    expect((await pass(T + 3 * DAY, note.id)).mine).toHaveLength(0);
  });

  it('is per person on a shared note', async () => {
    const T = day();
    const note = await createNote('Shared');
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/collaborators`,
      headers: { cookie },
      payload: { email: 'friend-follow@example.com' },
    });
    await setReminder(note.id, T);
    await setReminder(note.id, T, undefined, friendCookie);
    await pass(T + 1000, note.id);
    // Only the friend dismisses: only the owner hears again.
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/reminder/dismiss`,
      headers: { cookie: friendCookie },
    });
    const second = await pass(T + DAY + 1000, note.id);
    expect(second.mine).toHaveLength(1);
    expect(second.published).toHaveLength(1);
  });
});
