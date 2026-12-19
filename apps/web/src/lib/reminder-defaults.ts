/**
 * Keep's reminder for a note started on the Reminders page: three hours past
 * the current hour, or tomorrow at 08:00 once that would land after 20:00.
 * Read off keep.google.com at 00:11, 01:10, 05:10, 13:10, 17:10, 18:11, 19:11
 * and 20:10 local time.
 */
export function remindersPageDefault(now: Date): Date {
  const at = new Date(now);
  at.setMinutes(0, 0, 0);
  at.setHours(at.getHours() + 3);
  const sameDay =
    at.getFullYear() === now.getFullYear() &&
    at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate();
  if (sameDay && at.getHours() <= 20) return at;
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);
  return tomorrow;
}
