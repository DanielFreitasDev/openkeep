import type { TFunction } from 'i18next';
import { localeFor } from '../i18n/locales.js';
import { addDays, formatDay, startOfDay } from './reminder-time.js';

/**
 * How a reminder repeats: Keep's "Repeat" view as data, the RFC 5545 rule it is
 * stored as, and the sentence that says it (MATRIX REM-06). Texts and rules are
 * Keep's own, read off its script and its page on 2026-12-23.
 */

export type RepeatUnit = 'day' | 'week' | 'month' | 'year';

export interface Repeat {
  every: number;
  unit: RepeatUnit;
  /** Weeks: Monday is 0. None picked means the reminder's own day. */
  days: number[];
  /** Months: the same day, that weekday of the month (its second Tuesday), or the last day. */
  month: 'same' | 'weekday' | 'last';
  ends: 'never' | 'after' | 'on';
  count: number;
  until: Date;
}

const FREQ = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' } as const;
const CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/** What the view starts from: every day, for ever, with an end a year off in case one is wanted. */
export function newRepeat(now: Date): Repeat {
  return {
    every: 1,
    unit: 'day',
    days: [],
    month: 'same',
    ends: 'never',
    count: 2,
    until: new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()),
  };
}

/** Monday is 0. */
export const weekdayOf = (day: Date) => (day.getDay() + 6) % 7;

/** Which of the month's own weekdays a day is: 1 to 4, or -1 for the last. */
export function weekOfMonth(day: Date): number {
  return addDays(day, 7).getMonth() === day.getMonth() ? Math.ceil(day.getDate() / 7) : -1;
}

export const isLastOfMonth = (day: Date) => addDays(day, 1).getMonth() !== day.getMonth();

/** The end of a day here, as the instant RFC 5545 wants. */
function untilStamp(day: Date): string {
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59);
  return `${end.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
}

/** The rule for a reminder that starts on `day`. */
export function ruleOf(repeat: Repeat, day: Date): string {
  const parts = [`FREQ=${FREQ[repeat.unit]}`];
  if (repeat.every > 1) parts.push(`INTERVAL=${repeat.every}`);
  if (repeat.unit === 'week') {
    const days = repeat.days.length > 0 ? repeat.days : [weekdayOf(day)];
    parts.push(`BYDAY=${days.map((d) => CODES[d]).join(',')}`);
  } else if (repeat.unit === 'month' && repeat.month === 'weekday') {
    parts.push(`BYDAY=${weekOfMonth(day)}${CODES[weekdayOf(day)]}`);
  } else if (repeat.unit === 'month' && repeat.month === 'last') {
    parts.push('BYMONTHDAY=-1');
  }
  if (repeat.ends === 'after') parts.push(`COUNT=${repeat.count}`);
  if (repeat.ends === 'on') parts.push(`UNTIL=${untilStamp(repeat.until)}`);
  return parts.join(';');
}

/** A rule as this app can say it, with the weekday of the month it was written for. */
interface RuleText extends Repeat {
  week: number;
  weekday: number;
}

function readUntil(text: string): Date | null {
  const read = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(text);
  if (!read) return null;
  const [y = 0, mo = 0, d = 0, h = 0, mi = 0, s = 0] = read.slice(1, 7).map((n) => Number(n ?? 0));
  return startOfDay(read[7] ? new Date(Date.UTC(y, mo - 1, d, h, mi, s)) : new Date(y, mo - 1, d));
}

function readRule(rule: string, day: Date): RuleText | null {
  const parts = new Map(rule.split(';').map((p) => p.split('=', 2) as [string, string]));
  const take = (key: string) => {
    const value = parts.get(key);
    parts.delete(key);
    return value;
  };
  const freq = take('FREQ');
  const unit = (Object.keys(FREQ) as RepeatUnit[]).find((u) => FREQ[u] === freq);
  const every = Number(take('INTERVAL') ?? 1);
  const count = take('COUNT');
  const until = take('UNTIL');
  const byDay = take('BYDAY');
  const byMonthDay = take('BYMONTHDAY');
  take('WKST');
  if (!unit || !Number.isInteger(every) || every < 1 || parts.size > 0) return null;

  const read: RuleText = {
    ...newRepeat(day),
    every,
    unit,
    week: weekOfMonth(day),
    weekday: weekdayOf(day),
  };
  if (count) Object.assign(read, { ends: 'after', count: Number(count) });
  if (until) {
    const last = readUntil(until);
    if (!last) return null;
    Object.assign(read, { ends: 'on', until: last });
  }
  if (unit === 'week') {
    const days = byDay?.split(',').map((d) => CODES.indexOf(d)) ?? [weekdayOf(day)];
    if (byMonthDay || days.includes(-1)) return null;
    read.days = days.sort((a, b) => a - b);
  } else if (unit === 'month' && byDay) {
    const nth = /^(-1|[1-4])([A-Z]{2})$/.exec(byDay);
    const weekday = CODES.indexOf(nth?.[2] ?? '');
    if (!nth || weekday === -1 || byMonthDay) return null;
    Object.assign(read, { month: 'weekday', week: Number(nth[1]), weekday });
  } else if (unit === 'month' && byMonthDay === '-1') {
    read.month = 'last';
  } else if (byDay || (byMonthDay && (unit !== 'month' || Number(byMonthDay) !== day.getDate()))) {
    return null;
  }
  return read;
}

/** The view for a stored rule; null for one it has no way to show. */
export function repeatOf(rule: string, day: Date): Repeat | null {
  const read = readRule(rule, day);
  if (!read) return null;
  const { week: _week, weekday: _weekday, ...repeat } = read;
  return repeat;
}

/** The name of a weekday; Monday is 0. */
export function weekdayName(weekday: number, lang: string, width: 'long' | 'short' = 'long') {
  // 2026-01-05 is a Monday.
  return new Intl.DateTimeFormat(localeFor(lang).code, { weekday: width }).format(
    new Date(2026, 0, 5 + weekday),
  );
}

const WEEKS = { 1: 'week1', 2: 'week2', 3: 'week3', 4: 'week4', [-1]: 'weekLast' } as const;

/** What the texts about "the second Tuesday" of a month need. */
export const nthWeekday = (
  { week, weekday }: { week: number; weekday: number },
  t: TFunction<'reminders'>,
  lang: string,
) => ({ week: t(WEEKS[week as keyof typeof WEEKS]), day: weekdayName(weekday, lang) });

function sentence(r: RuleText, t: TFunction<'reminders'>, lang: string): string {
  const { every } = r;
  const once = every === 1;
  const repeats = () => {
    if (r.unit === 'day') return once ? t('repeatsDaily') : t('repeatsEveryDays', { every });
    if (r.unit === 'year') return once ? t('repeatsYearly') : t('repeatsEveryYears', { every });
    if (r.unit === 'week') {
      if (r.days.length === 0) {
        return once ? t('repeatsWeekly') : t('repeatsEveryWeeks', { every });
      }
      const days = new Intl.ListFormat(localeFor(lang).code, { type: 'conjunction' }).format(
        r.days.map((d) => weekdayName(d, lang)),
      );
      return once ? t('repeatsWeeklyOn', { days }) : t('repeatsEveryWeeksOn', { every, days });
    }
    if (r.month === 'last') {
      return once ? t('repeatsMonthlyLastDay') : t('repeatsEveryMonthsLastDay', { every });
    }
    if (r.month === 'same') {
      return once ? t('repeatsMonthlySameDay') : t('repeatsEveryMonthsSameDay', { every });
    }
    const nth = nthWeekday(r, t, lang);
    return once
      ? t('repeatsMonthlyWeekday', nth)
      : t('repeatsEveryMonthsWeekday', { every, ...nth });
  };
  if (r.ends === 'never') return repeats();
  return t('repeatAndEnd', {
    repeat: repeats(),
    end:
      r.ends === 'after'
        ? t('occursTimes', { times: r.count })
        : t('occursUntil', { date: formatDay(r.until, lang) }),
  });
}

/**
 * What the view is set to, in Keep's words: "Repeats every 2 weeks on Monday
 * and Thursday. Occurs until Dec 23, 2027".
 */
export function repeatSentence(
  repeat: Repeat,
  day: Date,
  t: TFunction<'reminders'>,
  lang: string,
): string {
  return sentence({ ...repeat, week: weekOfMonth(day), weekday: weekdayOf(day) }, t, lang);
}

/** The same for a stored rule, or null for one there are no words for. */
export function ruleSentence(
  rule: string,
  day: Date,
  t: TFunction<'reminders'>,
  lang: string,
): string | null {
  const read = readRule(rule, day);
  return read && sentence(read, t, lang);
}
