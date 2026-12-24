import { sql } from 'drizzle-orm';
import { boolean, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { notes } from './notes.js';

/** ONE reminder per (note, user) — Keep parity; per-user on shared notes. */
export const reminders = pgTable(
  'reminders',
  {
    noteId: uuid()
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Next occurrence; advanced by the fire job for recurring reminders. */
    remindAt: timestamp({ withTimezone: true }).notNull(),
    /** RFC-5545 RRULE body (e.g. FREQ=DAILY;INTERVAL=2); null = one-shot. */
    rrule: text(),
    /** Anchor for recurrence expansion. */
    dtstart: timestamp({ withTimezone: true }).notNull(),
    /** IANA zone — recurrence keeps wall-clock time across DST. */
    timezone: text().notNull(),
    /** For a whole day: `remindAt` says when it rings, and only its date is shown. */
    allDay: boolean().notNull().default(false),
    snoozedUntil: timestamp({ withTimezone: true }),
    /** Cross-device toast dismissal for the current occurrence. */
    acknowledgedAt: timestamp({ withTimezone: true }),
    /**
     * The occurrence that rang and that nobody has marked as complete since. Keep
     * goes on showing that one, so a recurring reminder needs it beside
     * `remindAt`, which has moved on.
     */
    rangAt: timestamp({ withTimezone: true }),
    /** It has rung and will not ring again: a one-shot, or a rule that ran out. */
    done: boolean().notNull().default(false),
    /** The person marked it as complete, for good. */
    completedAt: timestamp({ withTimezone: true }),
    /**
     * Keep notifies again 24 hours after the due time. Set when an occurrence
     * fires, cleared when that second notice goes out or when the person
     * dismisses, snoozes, edits or deletes the reminder — so it is sent once.
     */
    followUpAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ columns: [t.noteId, t.userId] }),
    index('reminders_due_idx')
      .on(sql`coalesce(${t.snoozedUntil}, ${t.remindAt})`)
      .where(sql`not ${t.done}`),
    index('reminders_user_idx').on(t.userId),
    index('reminders_follow_up_idx').on(t.followUpAt).where(sql`${t.followUpAt} is not null`),
  ],
);

/** Web Push subscriptions (one row per browser endpoint). */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    endpoint: text().notNull().unique(),
    p256dh: text().notNull(),
    auth: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('push_subscriptions_user_idx').on(t.userId)],
);
