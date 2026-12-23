import type { FullNote, ReminderOccurrence } from '@openkeep/shared';

/**
 * Date math for the Reminders calendar. Everything here works on calendar days
 * ("2026-12-19") rather than instants, so a month grid never depends on the
 * browser's zone; the one place a zone matters, deciding which day an instant
 * falls on, takes it as an argument (the viewer's zone by default).
 */

export interface DayCell {
  /** `YYYY-MM-DD` */
  key: string;
  year: number;
  /** 0-11 */
  month: number;
  day: number;
  inMonth: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, '0');

export function dayKey(year: number, month: number, day: number): string {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

/** The day key `delta` days after `key` (negative goes back). */
export function addDays(key: string, delta: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d + delta));
  return dayKey(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Moves `key` by whole months, clamping the day (Jan 31 + 1 month → Feb 28/29). */
export function addMonths(key: string, delta: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + delta, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return dayKey(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last));
}

const SUNDAY_FIRST_REGIONS = new Set([
  'US',
  'CA',
  'MX',
  'BR',
  'JP',
  'IN',
  'AU',
  'IL',
  'KR',
  'TW',
  'PH',
  'ZA',
  'CO',
  'PE',
  'VE',
  'HK',
  'SA',
  'AR',
  'CL',
  'PT',
  'ID',
  'TH',
  'SG',
]); // prettier-ignore

/**
 * First day of the week for a locale, 0 = Sunday … 6 = Saturday. Asks Intl
 * (`getWeekInfo`, or the older `weekInfo` property) and only guesses from the
 * region where a browser does not offer either.
 */
export function firstDayOfWeek(locale: string): number {
  try {
    const loc = new Intl.Locale(locale).maximize() as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info && typeof info.firstDay === 'number') return info.firstDay % 7; // 7 = Sunday
    return loc.region && SUNDAY_FIRST_REGIONS.has(loc.region) ? 0 : 1;
  } catch {
    return 0;
  }
}

/** The weeks of a month, from the week start before the 1st to the one after the last day. */
export function monthCells(year: number, month: number, weekStart: number): DayCell[] {
  const first = new Date(Date.UTC(year, month, 1));
  const lead = (first.getUTCDay() - weekStart + 7) % 7;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const total = Math.ceil((lead + daysInMonth) / 7) * 7;
  return Array.from({ length: total }, (_, i) => {
    const date = new Date(Date.UTC(year, month, 1 - lead + i));
    const y = date.getUTCFullYear();
    const m = date.getUTCMonth();
    const d = date.getUTCDate();
    return { key: dayKey(y, m, d), year: y, month: m, day: d, inMonth: m === month };
  });
}

/**
 * The window to ask the server for. A day in any zone starts no earlier than
 * 14 hours before UTC midnight of its date (UTC+14) and ends no later than 12
 * hours after the next one (UTC−12), so padding the grid by those bounds
 * covers it for every viewer without knowing which zone they are in; the
 * extras are dropped when entries are filed under their day.
 */
export function queryWindow(cells: DayCell[]): { from: string; to: string } {
  const first = cells[0]!;
  const last = cells[cells.length - 1]!;
  const from = Date.UTC(first.year, first.month, first.day) - 14 * HOUR_MS;
  const to = Date.UTC(last.year, last.month, last.day) + DAY_MS + 12 * HOUR_MS;
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar day an instant falls on in `timeZone` (the viewer's own when omitted). */
export function dayKeyOf(instant: Date | string | number, timeZone?: string): string {
  const cacheKey = timeZone ?? '';
  let f = dayFormatters.get(cacheKey);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      ...(timeZone ? { timeZone } : {}),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormatters.set(cacheKey, f);
  }
  const parts = f.formatToParts(new Date(instant));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year').padStart(4, '0')}-${get('month')}-${get('day')}`;
}

/**
 * Occurrences filed under the day they fall on for the viewer, earliest first.
 * One for a whole day keeps its own date in every zone, and leads its day.
 */
export function groupByDay(
  occurrences: readonly ReminderOccurrence[],
  timeZone?: string,
): Map<string, ReminderOccurrence[]> {
  const days = new Map<string, ReminderOccurrence[]>();
  const sorted = [...occurrences].sort(
    (a, b) =>
      Number(b.day !== null) - Number(a.day !== null) ||
      a.at.localeCompare(b.at) ||
      a.noteId.localeCompare(b.noteId),
  );
  for (const o of sorted) {
    const key = o.day ?? dayKeyOf(o.at, timeZone);
    const list = days.get(key);
    if (list) list.push(o);
    else days.set(key, [o]);
  }
  return days;
}

/** Weekday names starting at `weekStart`, in `locale`. */
export function weekdayNames(
  locale: string,
  weekStart: number,
  width: 'narrow' | 'short' | 'long',
): string[] {
  const f = new Intl.DateTimeFormat(locale, { weekday: width, timeZone: 'UTC' });
  // 2023-01-01 was a Sunday.
  return Array.from({ length: 7 }, (_, i) =>
    f.format(new Date(Date.UTC(2023, 0, 1 + ((weekStart + i) % 7)))),
  );
}

export function monthTitle(locale: string, year: number, month: number): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month, 1)));
}

/** A day written out in full ("Saturday, December 19, 2026"). */
export function dayTitle(locale: string, key: string): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** What a reminder is called on the calendar: its title, else what the note starts with. */
export function noteCaption(note: Pick<FullNote, 'title' | 'bodyHtml' | 'items'>): string {
  const title = note.title.trim();
  if (title) return title;
  const item = note.items.find((i) => i.text.trim() !== '');
  if (item) return item.text.trim();
  if (!note.bodyHtml) return '';
  const withBreaks = note.bodyHtml.replace(/<\/(p|li|h[1-6]|div|blockquote)>|<br\s*\/?>/gi, '\n');
  const text =
    typeof DOMParser === 'undefined'
      ? withBreaks
          .replace(/<[^>]*>/g, '')
          .replace(/&nbsp;/g, ' ')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, '&')
      : (new DOMParser().parseFromString(withBreaks, 'text/html').body.textContent ?? '');
  return (
    text
      .split('\n')
      .find((l) => l.trim() !== '')
      ?.trim() ?? ''
  );
}
