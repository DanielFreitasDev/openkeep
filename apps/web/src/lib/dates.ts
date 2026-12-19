import { format, isSameYear, isToday, isTomorrow, isYesterday } from 'date-fns';
import { localeFor as localeDefFor } from '../i18n/locales.js';

/** The date-fns locale of an i18n language tag. */
export function dateFnsLocale(lang: string) {
  return localeDefFor(lang).dateFns;
}

/** A time of day the way Keep prints it ("10:06\u202fAM", "08:00", "8:00"). */
function clock(date: Date, lang: string): string {
  return format(date, localeDefFor(lang).clock, { locale: dateFnsLocale(lang) });
}

/** Keep's "Edited" stamp: time when today, "Yesterday, HH:mm", else date. */
export function formatEdited(iso: string, lang: string): string {
  const date = new Date(iso);
  const locale = dateFnsLocale(lang);
  if (isToday(date)) return clock(date, lang);
  if (isYesterday(date)) return `${localeDefFor(lang).yesterday}, ${clock(date, lang)}`;
  if (isSameYear(date, new Date())) return format(date, 'd MMM', { locale });
  return format(date, 'd MMM yyyy', { locale });
}

/**
 * Reminder chip stamp: "Jul 30, 18:00" (this year) or with year. Given the
 * word, tomorrow reads as Keep's chip does: "Tomorrow, 8:00 AM" (REM-02).
 */
export function formatReminderTime(iso: string, lang: string, tomorrow?: string): string {
  const date = new Date(iso);
  const locale = dateFnsLocale(lang);
  const time = clock(date, lang);
  if (isToday(date)) return time;
  if (tomorrow && isTomorrow(date)) return `${tomorrow}, ${time}`;
  if (isSameYear(date, new Date())) return `${format(date, 'd MMM', { locale })}, ${time}`;
  return `${format(date, 'd MMM yyyy', { locale })}, ${time}`;
}

/**
 * Keep's version-history stamp: day, month and time, always absolute —
 * "18 de dez., 20:14" in pt-BR; the year joins once it is not this one.
 */
export function formatHistoryStamp(iso: string, lang: string): string {
  const date = new Date(iso);
  const locale = dateFnsLocale(lang);
  const patterns = localeDefFor(lang).historyStamp;
  return format(date, isSameYear(date, new Date()) ? patterns.sameYear : patterns.otherYear, {
    locale,
  });
}

/** Version history stamp: full date down to the second, so entries never tie. */
export function formatVersionStamp(iso: string, lang: string): string {
  const date = new Date(iso);
  return format(date, 'PPpp', { locale: dateFnsLocale(lang) });
}

/**
 * The day of a `before:`/`after:` chip. Parsed as local midnight (not UTC) so
 * the chip shows exactly the day that was typed, whatever the offset.
 */
export function formatSearchDay(day: string, lang: string): string {
  return format(new Date(`${day}T00:00:00`), 'PP', { locale: dateFnsLocale(lang) });
}

export function formatCreatedTooltip(iso: string, lang: string): string {
  // Keep stamps creation the way it stamps edits: "Created yesterday,
  // 7:11 PM", "Criação: ontem, 19:11".
  const stamp = formatEdited(iso, lang);
  return localeDefFor(lang).created(stamp);
}

/** A time of day on its own ("6:00\u202fPM", "18:00"), the way Keep's reminder menu writes it. */
export function formatClockTime(iso: string, lang: string): string {
  return clock(new Date(iso), lang);
}

/** Keep's reminder-menu weekday and time: "Mon, 8:00\u202fAM", "seg., 08:00". */
export function formatWeekdayTime(iso: string, lang: string): string {
  const date = new Date(iso);
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(date);
  return `${weekday}, ${clock(date, lang)}`;
}
