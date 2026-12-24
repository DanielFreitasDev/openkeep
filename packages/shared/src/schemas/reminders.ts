import { z } from 'zod';
import { zId } from './common.js';

export const zReminder = z.object({
  /** When it rings next. For a whole day this is still a moment: 9:00 AM of that day, usually. */
  remindAt: z.iso.datetime(),
  /** The reminder is for the day `remindAt` falls on in `timezone`, not for an hour of it. */
  allDay: z.boolean(),
  rrule: z.string().nullable(),
  timezone: z.string(),
  snoozedUntil: z.iso.datetime().nullable(),
  /**
   * The time that rang and that nobody has marked as complete since: what Keep
   * goes on showing, although `remindAt` of a repeating one is the next time.
   */
  rangAt: z.iso.datetime().nullable(),
  /** It has rung and will not ring again. */
  done: z.boolean(),
  /** When the person marked it as complete, for good. */
  completedAt: z.iso.datetime().nullable(),
});
export type Reminder = z.infer<typeof zReminder>;

export const zSetReminder = z.object({
  /** With a rule, the day it is counted from: the first time is the first one the rule falls on. */
  remindAt: z.iso.datetime(),
  /** Omit for a reminder with a time. */
  allDay: z.boolean().optional(),
  /** RFC-5545 RRULE body; omit/null for one-shot. */
  rrule: z.string().max(500).nullish(),
  timezone: z.string().max(80),
});
export type SetReminder = z.infer<typeof zSetReminder>;

export const zDeleteReminderQuery = z.object({
  /** Leaves its task in Google Tasks, where the reminder has one. */
  keepTask: z.literal('true').optional(),
});

export const zSnoozeReminder = z.object({
  until: z.iso.datetime(),
});

export const zPushSubscription = z.object({
  endpoint: z.url().max(2000),
  keys: z.object({ p256dh: z.string().max(300), auth: z.string().max(200) }),
});
export type PushSubscriptionInput = z.infer<typeof zPushSubscription>;

/**
 * The iCalendar subscription. `url` is null until the feed is turned on; the
 * secret lives in the URL, so this is deliberately NOT part of user settings
 * (which the client can PATCH wholesale).
 */
export const zCalendarFeed = z.object({ url: z.string().nullable() });
export type CalendarFeed = z.infer<typeof zCalendarFeed>;

/** The widest window the occurrences endpoint will expand (a month grid plus slack). */
export const MAX_OCCURRENCE_WINDOW_DAYS = 100;

/**
 * The calendar view's query: a half-open window `[from, to)` of real instants.
 * The client pads a month grid by the widest UTC offsets, so it never has to
 * know a zone's rules to ask for the right days.
 */
export const zOccurrencesQuery = z
  .object({ from: z.iso.datetime(), to: z.iso.datetime() })
  .refine((q) => new Date(q.to) > new Date(q.from), {
    message: '`to` must be after `from`',
    path: ['to'],
  })
  .refine(
    (q) =>
      new Date(q.to).getTime() - new Date(q.from).getTime() <=
      MAX_OCCURRENCE_WINDOW_DAYS * 24 * 60 * 60 * 1000,
    { message: `The window may span at most ${MAX_OCCURRENCE_WINDOW_DAYS} days`, path: ['to'] },
  );
export type OccurrencesQuery = z.infer<typeof zOccurrencesQuery>;

/** One moment a note's reminder is due. The note itself is read through `/api/notes`. */
export const zReminderOccurrence = z.object({
  noteId: zId,
  at: z.iso.datetime(),
  /** The day it takes up, when it is for the whole of it and not for the hour of `at`. */
  day: z.iso.date().nullable(),
  /** The reminder has rung for the last time (a one-shot that fired, or a rule that ran out). */
  done: z.boolean(),
  /** The person marked the reminder as complete. */
  completed: z.boolean(),
  /** `at` is the snoozed time rather than a scheduled one. */
  snoozed: z.boolean(),
  recurring: z.boolean(),
});
export type ReminderOccurrence = z.infer<typeof zReminderOccurrence>;

export const zOccurrences = z.object({
  occurrences: z.array(zReminderOccurrence),
  /** Some recurring reminder had more occurrences in the window than are listed. */
  truncated: z.boolean(),
});
export type Occurrences = z.infer<typeof zOccurrences>;
