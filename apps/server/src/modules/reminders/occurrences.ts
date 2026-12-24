import { reminderMoment } from '@openkeep/shared';
import { occurrencesBetween } from '../../lib/recurrence.js';

/** What the expander needs from a reminders row. */
export interface ReminderSource {
  remindAt: Date;
  rrule: string | null;
  dtstart: Date;
  timezone: string;
  snoozedUntil: Date | null;
  rangAt: Date | null;
  done: boolean;
}

export interface ExpandedOccurrence {
  at: Date;
  /** The reminder is finished: a one-shot that fired, or a rule that ran out. */
  done: boolean;
  /** This is the snoozed time, not one the rule or the date produced. */
  snoozed: boolean;
}

/**
 * Every moment one reminder is due in `[from, to)`, as real instants. Both the
 * calendar view and its tests go through here.
 *
 * - A one-shot is due at its snoozed time when snoozed, also once it has rung
 *   then, else at `remindAt` (the same moment the list's chip shows).
 * - A recurring reminder is expanded from its anchor by the recurrence wrapper,
 *   in the reminder's own zone, so a 09:00 reminder stays at 09:00 on the wall
 *   across daylight saving and lands on the right instant.
 * - Snoozing a recurring reminder delays the occurrence that was pending: the
 *   fire job fires it at the snoozed time and then moves on to the first
 *   occurrence after that moment. So the snoozed time is listed, and the rule's
 *   occurrences from `remindAt` up to it never happen and are left out.
 */
export function expandReminder(
  r: ReminderSource,
  from: Date,
  to: Date,
  limit: number,
): { occurrences: ExpandedOccurrence[]; truncated: boolean } {
  const inWindow = (d: Date) => d >= from && d < to;

  if (r.rrule === null) {
    const at = reminderMoment(r);
    return {
      occurrences: inWindow(at) ? [{ at, done: r.done, snoozed: r.snoozedUntil !== null }] : [],
      truncated: false,
    };
  }

  let dates: Date[];
  try {
    // `between` is inclusive at both ends; the window is half-open, and one
    // extra row tells a full window from one that ran into the cap.
    dates = occurrencesBetween({
      rrule: r.rrule,
      dtstart: r.dtstart,
      timezone: r.timezone,
      from,
      to,
      limit: limit + 1,
    }).filter(inWindow);
  } catch {
    // A rule the expander rejects must not break the whole answer.
    dates = [];
  }
  const truncated = dates.length > limit;
  const occurrences: ExpandedOccurrence[] = dates
    .slice(0, limit)
    .filter((d) => r.snoozedUntil === null || d < r.remindAt || d >= r.snoozedUntil)
    .map((at) => ({ at, done: r.done, snoozed: false }));

  if (r.snoozedUntil !== null && inWindow(r.snoozedUntil)) {
    occurrences.push({ at: r.snoozedUntil, done: r.done, snoozed: true });
    occurrences.sort((a, b) => a.at.getTime() - b.at.getTime());
  }
  return { occurrences, truncated };
}
