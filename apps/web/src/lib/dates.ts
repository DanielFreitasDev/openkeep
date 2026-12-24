import { format, isSameYear, isToday, isTomorrow, isYesterday } from 'date-fns';
import { localeFor as localeDefFor } from '../i18n/locales.js';
import { dayKeyOf } from './reminder-calendar.js';

/** The date-fns locale of an i18n language tag. */
export function dateFnsLocale(lang: string) {
  return localeDefFor(lang).dateFns;
}

/** A time of day the way Keep prints it ("10:06\u202fAM", "08:00", "8:00"). */
function clock(date: Date, lang: string): string {
  return format(date, localeDefFor(lang).clock, { locale: dateFnsLocale(lang) });
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * A day the way Keep writes it, the year only when it is not this one:
 * "Aug 2" and "Aug 2, 2025", "2 de ago." and "2 de ago. de 2025", "2 ago" and
 * "2 ago 2025". Those are the browser's own medium dates in each language
 * (compared with Keep's tables on 2026-12-22); date-fns has no pattern for the
 * Portuguese ones.
 */
function dayStamp(date: Date, lang: string): string {
  const { code } = localeDefFor(lang);
  const thisYear = isSameYear(date, new Date());
  const key = `${code} ${thisYear}`;
  let format = dayFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(code, {
      day: 'numeric',
      month: 'short',
      ...(thisYear ? {} : { year: 'numeric' }),
    });
    dayFormats.set(key, format);
  }
  return format.format(date);
}

/** Keep's "Edited" stamp: the time when today, "yesterday, <time>", else the day. */
export function formatEdited(iso: string, lang: string): string {
  const date = new Date(iso);
  if (isToday(date)) return clock(date, lang);
  if (isYesterday(date)) return `${localeDefFor(lang).yesterday}, ${clock(date, lang)}`;
  return dayStamp(date, lang);
}

/** The words a reminder uses for the days around today. */
export interface DayWords {
  yesterday: string;
  today: string;
  tomorrow: string;
}

/** The reminder chip's stamp: "Tomorrow, 8:00 AM", "Aug 2, 8:00 AM" (REM-02). */
export function formatReminderTime(iso: string, lang: string, words: DayWords): string {
  const date = new Date(iso);
  const day = isToday(date)
    ? words.today
    : isYesterday(date)
      ? words.yesterday
      : isTomorrow(date)
        ? words.tomorrow
        : dayStamp(date, lang);
  return `${day}, ${clock(date, lang)}`;
}

/**
 * The chip of a reminder for a whole day, as Keep's: "Tomorrow", "Dec 29". The
 * day is the one it is in the reminder's own time zone, wherever this one is.
 */
export function formatReminderDay(
  iso: string,
  timezone: string,
  lang: string,
  words: DayWords,
): string {
  const date = reminderDay(iso, timezone);
  if (isToday(date)) return words.today;
  if (isYesterday(date)) return words.yesterday;
  if (isTomorrow(date)) return words.tomorrow;
  const { code } = localeDefFor(lang);
  return new Intl.DateTimeFormat(code, {
    day: 'numeric',
    month: 'short',
    ...(isSameYear(date, new Date()) ? {} : { year: 'numeric' }),
  }).format(date);
}

/** The start, here, of the day an instant falls on in `timezone`. */
export function reminderDay(iso: string, timezone: string): Date {
  return new Date(`${dayKeyOf(iso, timezone)}T00:00`);
}

/**
 * Keep's version-history stamp: day and time, always absolute —
 * "18 de dez., 20:14" in pt-BR; the year joins once it is not this one.
 */
export function formatHistoryStamp(iso: string, lang: string): string {
  const date = new Date(iso);
  return `${dayStamp(date, lang)}, ${clock(date, lang)}`;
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
