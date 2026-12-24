import { type Reminder, reminderMoment } from '@openkeep/shared';
import type { TFunction } from 'i18next';
import { formatReminderDay, formatReminderTime, reminderDay } from './dates.js';

/** A reminder as it is shown and edited; the composer's has no note yet and never rang. */
export interface ReminderDraft {
  remindAt: string;
  allDay?: boolean;
  timezone: string;
  rrule?: string | null;
  snoozedUntil?: string | null;
  rangAt?: string | null;
  completedAt?: string | null;
}

/** Put off to an hour, a reminder is no longer for the whole day. */
const isWholeDay = (reminder: ReminderDraft) => Boolean(reminder.allDay && !reminder.snoozedUntil);

/** From when on a reminder counts as gone by. For a whole day that is its very start, as on Keep. */
export function passesAt(reminder: ReminderDraft): number {
  const moment = reminderMoment(reminder);
  return isWholeDay(reminder)
    ? reminderDay(moment, reminder.timezone).getTime()
    : Date.parse(moment);
}

/** Keep's words for when it is: "Today, 5:36 AM", "Dec 29" for a whole day. */
export function reminderWhen(
  reminder: ReminderDraft,
  t: TFunction<'reminders'>,
  lang: string,
): string {
  const moment = reminderMoment(reminder);
  const words = { yesterday: t('yesterday'), today: t('today'), tomorrow: t('tomorrow') };
  return isWholeDay(reminder)
    ? formatReminderDay(moment, reminder.timezone, lang, words)
    : formatReminderTime(moment, lang, words);
}

/**
 * What a reminder becomes once it is marked as complete, as the server has it:
 * a repeating one goes on to its next time, any other is over. Null when only
 * the server can tell, which knows the rule's next time.
 */
export function completed(reminder: Reminder, now: Date): Reminder | null {
  if (reminder.rrule && !reminder.done) {
    return Date.parse(reminder.remindAt) > now.getTime()
      ? { ...reminder, snoozedUntil: null, rangAt: null }
      : null;
  }
  return { ...reminder, done: true, completedAt: reminder.completedAt ?? now.toISOString() };
}
