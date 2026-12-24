/**
 * The moment a reminder is about right now: the one that rang and that nobody
 * has marked as complete yet, else the hour it was put off to, else the next
 * time it rings. Keep goes on showing the time that has gone by until the
 * person is done with it, a repeating reminder's too.
 */
export function reminderMoment<T>(reminder: {
  remindAt: T;
  snoozedUntil?: T | null;
  rangAt?: T | null;
}): T {
  return reminder.rangAt ?? reminder.snoozedUntil ?? reminder.remindAt;
}
