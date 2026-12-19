import type { Occurrences, Reminder, ReminderOccurrence, SetReminder } from '@openkeep/shared';
import { and, eq, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { noteMembers, notes } from '../../db/schema/notes.js';
import { reminders } from '../../db/schema/reminders.js';
import { errors } from '../../lib/errors.js';
import { isValidRule, nextOccurrence } from '../../lib/recurrence.js';
import { assertNoteAccess, assertNotTrashed } from '../notes/access.js';
import { expandReminder } from './occurrences.js';

type ReminderRow = typeof reminders.$inferSelect;

export function toReminderDto(row: ReminderRow): Reminder {
  return {
    remindAt: row.remindAt.toISOString(),
    rrule: row.rrule,
    timezone: row.timezone,
    snoozedUntil: row.snoozedUntil ? row.snoozedUntil.toISOString() : null,
    done: row.done,
  };
}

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
    throw errors.badRequest('Invalid recurrence rule');
  }

  const remindAt = new Date(input.remindAt);
  const values = {
    noteId,
    userId,
    remindAt,
    rrule: input.rrule ?? null,
    dtstart: remindAt,
    timezone: input.timezone,
    snoozedUntil: null,
    acknowledgedAt: null,
    done: false,
  };
  const [row] = await db
    .insert(reminders)
    .values(values)
    .onConflictDoUpdate({ target: [reminders.noteId, reminders.userId], set: values })
    .returning();
  return toReminderDto(row!);
}

export async function deleteReminder(db: Db, userId: string, noteId: string): Promise<void> {
  await assertNoteAccess(db, userId, noteId);
  await db.delete(reminders).where(and(eq(reminders.noteId, noteId), eq(reminders.userId, userId)));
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
    .set({ snoozedUntil: until, acknowledgedAt: null, done: false })
    .where(and(eq(reminders.noteId, noteId), eq(reminders.userId, userId)))
    .returning();
  if (!row) throw errors.notFound();
  return toReminderDto(row);
}

/** Cross-device toast dismissal for the current occurrence. */
export async function dismissReminder(db: Db, userId: string, noteId: string): Promise<void> {
  await assertNoteAccess(db, userId, noteId);
  const [row] = await db
    .update(reminders)
    .set({ acknowledgedAt: new Date() })
    .where(and(eq(reminders.noteId, noteId), eq(reminders.userId, userId)))
    .returning();
  if (!row) throw errors.notFound();
}

export interface FiredReminder {
  noteId: string;
  userId: string;
  remindAt: Date;
  noteTitle: string;
}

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
      let advance: Partial<typeof reminders.$inferInsert>;
      if (rem.rrule) {
        const next = nextOccurrence({
          rrule: rem.rrule,
          dtstart: rem.dtstart,
          timezone: rem.timezone,
          after: now,
        });
        advance = next
          ? { remindAt: next, snoozedUntil: null, acknowledgedAt: null, done: false }
          : { done: true, snoozedUntil: null };
      } else {
        advance = { done: true, snoozedUntil: null };
      }
      await tx
        .update(reminders)
        .set(advance)
        .where(and(eq(reminders.noteId, rem.noteId), eq(reminders.userId, rem.userId)));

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
        remindAt: rem.snoozedUntil ?? rem.remindAt,
        noteTitle: note && !note.locked ? note.title : '',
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
      rrule: reminders.rrule,
      dtstart: reminders.dtstart,
      timezone: reminders.timezone,
      snoozedUntil: reminders.snoozedUntil,
      done: reminders.done,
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
        done: o.done,
        snoozed: o.snoozed,
        recurring: row.rrule !== null,
      });
    }
  }
  occurrences.sort((a, b) => a.at.localeCompare(b.at) || a.noteId.localeCompare(b.noteId));
  return { occurrences, truncated };
}
