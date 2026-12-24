import type { Occurrences, Reminder, ReminderOccurrence, SetReminder } from '@openkeep/shared';
import { and, eq, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { googleTaskLinks } from '../../db/schema/google.js';
import { noteMembers, notes } from '../../db/schema/notes.js';
import { reminders } from '../../db/schema/reminders.js';
import { errors } from '../../lib/errors.js';
import { dayIn, firstOccurrence, isValidRule, nextOccurrence } from '../../lib/recurrence.js';
import { assertNoteAccess, assertNotTrashed } from '../notes/access.js';
import { expandReminder } from './occurrences.js';

type ReminderRow = typeof reminders.$inferSelect;

export function toReminderDto(row: ReminderRow): Reminder {
  return {
    remindAt: row.remindAt.toISOString(),
    allDay: row.allDay,
    rrule: row.rrule,
    timezone: row.timezone,
    snoozedUntil: row.snoozedUntil?.toISOString() ?? null,
    rangAt: row.rangAt?.toISOString() ?? null,
    done: row.done,
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

const own = (userId: string, noteId: string) =>
  and(eq(reminders.noteId, noteId), eq(reminders.userId, userId));

function assertTimezone(tz: string): void {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    throw errors.badRequest(`Unknown timezone: ${tz}`);
  }
}

export async function setReminder(
  db: Db,
  userId: string,
  noteId: string,
  input: SetReminder,
): Promise<Reminder> {
  const { note } = await assertNoteAccess(db, userId, noteId);
  assertNotTrashed(note);
  assertTimezone(input.timezone);
  if (input.rrule && !isValidRule(input.rrule)) {
    throw errors.badRequest('Invalid recurrence rule: RFC 5545, hourly at the most');
  }

  const { timezone } = input;
  const dtstart = new Date(input.remindAt);
  const rrule = input.rrule ?? null;
  const values = {
    noteId,
    userId,
    // Every Monday, set on a Thursday, starts on the Monday (as on Keep).
    remindAt: rrule ? firstOccurrence({ rrule, dtstart, timezone }) : dtstart,
    allDay: input.allDay ?? false,
    rrule,
    dtstart,
    timezone,
    snoozedUntil: null,
    rangAt: null,
    acknowledgedAt: null,
    done: false,
    completedAt: null,
    followUpAt: null,
  };
  const [row] = await db
    .insert(reminders)
    .values(values)
    .onConflictDoUpdate({ target: [reminders.noteId, reminders.userId], set: values })
    .returning();
  return toReminderDto(row!);
}

/** With `keepTask` its task stays in Google Tasks, on its own from now on. */
export async function deleteReminder(
  db: Db,
  userId: string,
  noteId: string,
  { keepTask = false } = {},
): Promise<void> {
  await assertNoteAccess(db, userId, noteId);
  await db.transaction(async (tx) => {
    if (keepTask) {
      await tx
        .delete(googleTaskLinks)
        .where(and(eq(googleTaskLinks.noteId, noteId), eq(googleTaskLinks.userId, userId)));
    }
    await tx.delete(reminders).where(own(userId, noteId));
  });
}

export async function snoozeReminder(
  db: Db,
  userId: string,
  noteId: string,
  until: Date,
): Promise<Reminder> {
  await assertNoteAccess(db, userId, noteId);
  const [row] = await db
    .update(reminders)
    .set({
      snoozedUntil: until,
      rangAt: null,
      acknowledgedAt: null,
      done: false,
      completedAt: null,
      followUpAt: null,
    })
    .where(own(userId, noteId))
    .returning();
  if (!row) throw errors.notFound();
  return toReminderDto(row);
}

/**
 * What the reminder was for is done (Keep's "Mark task as complete"). One that
 * will not ring again is complete for good. A repeating one is only through
 * with the time that rang: it goes on to its next, and one that has not rung
 * yet has nothing to be through with.
 */
export async function completeReminder(
  db: Db,
  userId: string,
  noteId: string,
  now = new Date(),
): Promise<Reminder> {
  await assertNoteAccess(db, userId, noteId);
  return db.transaction(async (tx) => {
    const [rem] = await tx.select().from(reminders).where(own(userId, noteId)).for('update');
    if (!rem) throw errors.notFound();
    const { rrule, dtstart, timezone, remindAt } = rem;
    const next =
      rrule && !rem.done
        ? remindAt > now
          ? remindAt
          : nextOccurrence({ rrule, dtstart, timezone, after: now })
        : null;
    const [row] = await tx
      .update(reminders)
      .set({
        acknowledgedAt: now,
        followUpAt: null,
        ...(next
          ? { remindAt: next, snoozedUntil: null, rangAt: null }
          : { done: true, completedAt: rem.completedAt ?? now }),
      })
      .where(own(userId, noteId))
      .returning();
    return toReminderDto(row!);
  });
}

/**
 * Cross-device toast dismissal for the current occurrence. A dismissed
 * reminder has been seen, so Keep's second notice a day later is called off.
 */
export async function dismissReminder(db: Db, userId: string, noteId: string): Promise<void> {
  await assertNoteAccess(db, userId, noteId);
  const [row] = await db
    .update(reminders)
    .set({ acknowledgedAt: new Date(), followUpAt: null })
    .where(own(userId, noteId))
    .returning();
  if (!row) throw errors.notFound();
}

export interface FiredReminder {
  noteId: string;
  userId: string;
  remindAt: Date;
  noteTitle: string;
  /** The second notice, a day after `remindAt` (REM-04). */
  followUp?: boolean;
}

/** Keep notifies at the due time "and again 24 hours later" (Help Center 3187168). */
export const FOLLOW_UP_DELAY_MS = 24 * 60 * 60 * 1000;

/**
 * Fire pass: claims due reminders with FOR UPDATE SKIP LOCKED and advances
 * them INSIDE the claiming transaction (no double-fire across instances).
 * Returns what fired so the caller can notify (WS + push).
 */
export async function fireDueReminders(db: Db, now = new Date()): Promise<FiredReminder[]> {
  return db.transaction(async (tx) => {
    const due = await tx
      .select()
      .from(reminders)
      .where(
        and(
          eq(reminders.done, false),
          or(
            and(isNotNull(reminders.snoozedUntil), lte(reminders.snoozedUntil, now)),
            and(sql`${reminders.snoozedUntil} is null`, lte(reminders.remindAt, now)),
          ),
        ),
      )
      .for('update', { skipLocked: true })
      .limit(200);

    const fired: FiredReminder[] = [];
    for (const rem of due) {
      const occurrence = rem.snoozedUntil ?? rem.remindAt;
      // The second notice is due a day after this occurrence — unless the
      // fire itself came that late (the server was down), when it would only
      // repeat the first one.
      const followAt = new Date(occurrence.getTime() + FOLLOW_UP_DELAY_MS);
      const followUpAt = followAt.getTime() > now.getTime() ? followAt : null;
      const next = rem.rrule
        ? nextOccurrence({
            rrule: rem.rrule,
            dtstart: rem.dtstart,
            timezone: rem.timezone,
            after: now,
          })
        : null;
      await tx
        .update(reminders)
        .set({
          rangAt: occurrence,
          snoozedUntil: null,
          // What was dismissed or completed is the time before this one.
          acknowledgedAt: null,
          followUpAt,
          ...(next ? { remindAt: next } : { done: true }),
        })
        .where(own(rem.userId, rem.noteId));

      // The title rides along into a toast and a push notification, which is
      // exactly the lock screen a protected note must not appear on — so it
      // is read through the membership row and comes back empty when locked.
      const [note] = await tx
        .select({ title: notes.title, locked: noteMembers.locked })
        .from(notes)
        .innerJoin(
          noteMembers,
          and(eq(noteMembers.noteId, notes.id), eq(noteMembers.userId, rem.userId)),
        )
        .where(eq(notes.id, rem.noteId));
      fired.push({
        noteId: rem.noteId,
        userId: rem.userId,
        remindAt: occurrence,
        noteTitle: note && !note.locked ? note.title : '',
      });
    }
    return fired;
  });
}

/**
 * The second notice (REM-04): once per fired occurrence, a day after it, and
 * only while nobody has dismissed it. Dismissing, completing, snoozing, editing
 * or deleting the reminder clears `followUpAt`, and so does sending this — in the
 * claiming transaction, like the first fire, so two instances never both send it. A
 * note in the trash, or one the person left, gets nothing. It travels through
 * the same channels as the first notice (the open app, and push only on the
 * browsers the person subscribed), so their notification choices hold.
 */
export async function fireReminderFollowUps(db: Db, now = new Date()): Promise<FiredReminder[]> {
  return db.transaction(async (tx) => {
    const due = await tx
      .select({
        noteId: reminders.noteId,
        userId: reminders.userId,
        followUpAt: reminders.followUpAt,
        acknowledgedAt: reminders.acknowledgedAt,
      })
      .from(reminders)
      .where(and(isNotNull(reminders.followUpAt), lte(reminders.followUpAt, now)))
      .for('update', { skipLocked: true })
      .limit(200);

    const fired: FiredReminder[] = [];
    for (const rem of due) {
      await tx.update(reminders).set({ followUpAt: null }).where(own(rem.userId, rem.noteId));
      if (rem.acknowledgedAt !== null || rem.followUpAt === null) continue;

      const [note] = await tx
        .select({ title: notes.title, locked: noteMembers.locked, trashedAt: notes.trashedAt })
        .from(notes)
        .innerJoin(
          noteMembers,
          and(eq(noteMembers.noteId, notes.id), eq(noteMembers.userId, rem.userId)),
        )
        .where(eq(notes.id, rem.noteId));
      if (!note || note.trashedAt !== null) continue;
      fired.push({
        noteId: rem.noteId,
        userId: rem.userId,
        remindAt: new Date(rem.followUpAt.getTime() - FOLLOW_UP_DELAY_MS),
        noteTitle: note.locked ? '' : note.title,
        followUp: true,
      });
    }
    return fired;
  });
}

/** Per-reminder ceiling: an hourly rule over a 100-day window is 2,400 rows nobody can read. */
const MAX_OCCURRENCES_PER_REMINDER = 400;

/**
 * The caller's own reminders on notes they still belong to, expanded into the
 * moments they are due inside `[from, to)`. Trashed notes and templates have
 * no place on a calendar; everything else the Reminders list shows is here.
 * Only ids and times leave: the note's title and body travel through
 * `/api/notes`, which is where protected notes are blanked.
 */
export async function listOccurrences(
  db: Db,
  userId: string,
  from: Date,
  to: Date,
): Promise<Occurrences> {
  const rows = await db
    .select({
      noteId: reminders.noteId,
      remindAt: reminders.remindAt,
      allDay: reminders.allDay,
      rrule: reminders.rrule,
      dtstart: reminders.dtstart,
      timezone: reminders.timezone,
      snoozedUntil: reminders.snoozedUntil,
      rangAt: reminders.rangAt,
      done: reminders.done,
      completedAt: reminders.completedAt,
    })
    .from(reminders)
    .innerJoin(notes, eq(reminders.noteId, notes.id))
    .innerJoin(
      noteMembers,
      and(eq(noteMembers.noteId, notes.id), eq(noteMembers.userId, reminders.userId)),
    )
    .where(
      and(eq(reminders.userId, userId), isNull(notes.trashedAt), eq(noteMembers.isTemplate, false)),
    );

  const occurrences: ReminderOccurrence[] = [];
  let truncated = false;
  for (const row of rows) {
    const expanded = expandReminder(row, from, to, MAX_OCCURRENCES_PER_REMINDER);
    truncated ||= expanded.truncated;
    for (const o of expanded.occurrences) {
      occurrences.push({
        noteId: row.noteId,
        at: o.at.toISOString(),
        // Snoozed to an hour, it is no longer for the whole day.
        day: row.allDay && !o.snoozed ? dayIn(o.at, row.timezone) : null,
        done: o.done,
        completed: row.completedAt !== null,
        snoozed: o.snoozed,
        recurring: row.rrule !== null,
      });
    }
  }
  occurrences.sort((a, b) => a.at.localeCompare(b.at) || a.noteId.localeCompare(b.noteId));
  return { occurrences, truncated };
}
