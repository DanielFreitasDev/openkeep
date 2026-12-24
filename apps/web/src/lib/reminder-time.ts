import { localeFor } from '../i18n/locales.js';

/**
 * The moments Keep's reminder box offers, and how it reads what is typed into
 * its date and its time (MATRIX REM-05). Read off Keep's own page and script on
 * 2026-12-23; everything is in the browser's time zone.
 */

/** The person's own times of day (Settings), as `HH:MM`. */
export interface DayTimes {
  morning: string;
  afternoon: string;
  evening: string;
}

/** Keep's fourth time of day is the same for everyone. */
export const NIGHT = '20:00';

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The start of the day `n` days after `date`'s. */
export function addDays(date: Date, n: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
}

/** That time (`HH:MM`) of that day. */
export function at(day: Date, time: string): Date {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
}

export function timeOf(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export const sameDay = (a: Date, b: Date) => startOfDay(a).getTime() === startOfDay(b).getTime();

/** The three moments of the menu; "later today" goes once its hour has come. */
export function menuMoments(now: Date, times: DayTimes) {
  const evening = at(now, times.evening);
  // The Monday of the week after this one, and the week starts on Monday: a
  // Sunday is still in this one, so tomorrow is not it.
  const weekday = (now.getDay() + 6) % 7;
  return {
    laterToday: now.getHours() < evening.getHours() ? evening : null,
    tomorrow: at(addDays(now, 1), times.morning),
    nextWeek: at(addDays(now, weekday === 6 ? 8 : 7 - weekday), times.morning),
  };
}

/**
 * What "Pick date & time" starts from when there is no reminder yet: three
 * hours from now, to the nearest half hour, or tomorrow morning once the
 * evening has come or those three hours would run into tomorrow.
 */
export function freshMoment(now: Date, times: DayTimes): Date {
  const later = new Date(now);
  later.setHours(now.getHours() + 3);
  if (now >= at(now, times.evening) || !sameDay(later, now)) {
    return at(addDays(now, 1), times.morning);
  }
  const half = Math.round(now.getMinutes() / 30) * 30;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 3, half);
}

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}]/gu, '');

/** "AM" or "PM" as the language writes it. */
function dayHalf(hour: number, lang: string): string {
  const parts = new Intl.DateTimeFormat(localeFor(lang).code, {
    hour: 'numeric',
    hour12: true,
  }).formatToParts(new Date(2026, 0, 1, hour));
  return letters(parts.find((p) => p.type === 'dayPeriod')?.value ?? '');
}

/**
 * A typed time as `HH:MM`, or null when it is not one: "9", "930", "9:30",
 * "21h15", "9 pm", "9p", "12 am".
 */
export function parseTime(text: string, lang: string): string | null {
  const read = /^(\d+)(?:\D(\d+))?(.*)$/.exec(text.trim());
  if (!read?.[1]) return null;
  const run = read[1];
  let hour = Number(run.length > 2 ? run.slice(0, -2) : run);
  const minute = Number(run.length > 2 ? run.slice(-2) : (read[2] ?? 0));
  const half = letters(read[3] ?? '');
  if (half && hour < 12 && dayHalf(21, lang).startsWith(half)) hour += 12;
  else if (half && hour === 12 && dayHalf(9, lang).startsWith(half)) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** The day, always with its year: "Dec 31, 2026", "31 de dez. de 2026". */
export function formatDay(day: Date, lang: string): string {
  return new Intl.DateTimeFormat(localeFor(lang).code, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(day);
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function realDay(year: number, month: number, day: number): Date | null {
  const date = new Date(year < 100 ? 2000 + year : year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/**
 * A typed day, or null when it is not one: the language's short date
 * ("12/31/2026", "31/12/2026") or one with the month's name ("Dec 31, 2026",
 * "31 de dez. de 2026").
 */
export function parseDay(text: string, lang: string): Date | null {
  const { code } = localeFor(lang);
  const numbers = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(text.trim());
  if (numbers) {
    const [a, b, year] = numbers.slice(1).map(Number) as [number, number, number];
    const order = new Intl.DateTimeFormat(code).formatToParts(new Date()).map((p) => p.type);
    const monthFirst = order.indexOf('month') < order.indexOf('day');
    return monthFirst ? realDay(year, a, b) : realDay(year, b, a);
  }
  const words = plain(text)
    .split(/[\s.,]+/)
    .filter((w) => w !== '' && w !== 'de');
  const name = words.find((w) => /^\p{L}{3,}$/u.test(w));
  const year = words.find((w) => /^\d{4}$/.test(w));
  const day = words.find((w) => /^\d{1,2}$/.test(w));
  if (words.length !== 3 || !name || !year || !day) return null;
  const long = new Intl.DateTimeFormat(code, { month: 'long' });
  const month = Array.from({ length: 12 }, (_, i) => plain(long.format(new Date(2026, i, 1))));
  const index = month.findIndex((m) => m.startsWith(name));
  return index === -1 ? null : realDay(Number(year), index + 1, Number(day));
}
