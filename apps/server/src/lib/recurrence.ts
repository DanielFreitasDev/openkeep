import rrulePkg from 'rrule';

// rrule ships CJS; the named export only exists via interop in some loaders.
const { RRule } = rrulePkg;

/**
 * Recurrence wrapper — the ONLY module that touches the dormant `rrule` lib.
 *
 * Strategy: never use rrule's tzid path (known DST quirks). All expansion
 * happens in "fake UTC" wall-clock space for the reminder's IANA zone; we
 * convert real→wall before and wall→real after. Wall time stays stable across
 * DST transitions by construction.
 */

interface WallParts {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a step of a rule lasts, by its FREQ; months and years vary, and are few. */
const STEP_MS: Partial<Record<number, number>> = {
  [RRule.WEEKLY]: 7 * DAY_MS,
  [RRule.DAILY]: DAY_MS,
  [RRule.HOURLY]: DAY_MS / 24,
};

/**
 * How far a rule is followed for the next time it falls on: half a second's
 * work. Daily ones get 137 years, hourly ones five.
 */
const MAX_STEPS = 50_000;

/** The times of the day a rule can name: every quarter of an hour. */
const MAX_TIMES = 24 * 4;

const partsCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz: string): Intl.DateTimeFormat {
  let f = partsCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    partsCache.set(tz, f);
  }
  return f;
}

export function utcToWall(date: Date, tz: string): WallParts {
  const parts = formatterFor(tz).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    y: get('year'),
    mo: get('month'),
    d: get('day'),
    h: get('hour') % 24,
    mi: get('minute'),
    s: get('second'),
  };
}

/** The calendar day of an instant in `tz`, as `YYYY-MM-DD`. */
export function dayIn(date: Date, tz: string): string {
  const { y, mo, d } = utcToWall(date, tz);
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Interpret wall-clock parts in `tz` as a real UTC instant.
 *
 * Two edge cases decide which instant a wall time means, and both follow
 * RFC 5545: a time that happens twice (clocks going back) is the FIRST
 * occurrence, and a time that never happens (clocks going forward) is read
 * with the offset in force BEFORE the gap, so 02:30 in a spring-forward gap
 * lands where 03:30 is on the wall, never an hour early.
 */
export function wallToUtc(tz: string, w: WallParts): Date {
  const guess = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  // A zone changes offset at most once in a day, so the offsets a day either
  // side of the guess bracket every offset the wall time can mean.
  const before = offsetAt(new Date(guess - DAY_MS), tz);
  const after = offsetAt(new Date(guess + DAY_MS), tz);
  const candidates = [...new Set([before, after])]
    .map((offset) => guess - offset)
    .filter((utc) => offsetAt(new Date(utc), tz) === guess - utc);
  // Both offsets valid: the wall time repeats; the earlier instant is the first.
  if (candidates.length > 0) return new Date(Math.min(...candidates));
  // None valid: inside a gap.
  return new Date(guess - before);
}

function offsetAt(date: Date, tz: string): number {
  const w = utcToWall(date, tz);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - date.getTime();
}

function toFakeUtc(date: Date, tz: string): Date {
  const w = utcToWall(date, tz);
  return new Date(Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s));
}

function fromFakeUtc(fake: Date, tz: string): Date {
  return wallToUtc(tz, {
    y: fake.getUTCFullYear(),
    mo: fake.getUTCMonth() + 1,
    d: fake.getUTCDate(),
    h: fake.getUTCHours(),
    mi: fake.getUTCMinutes(),
    s: fake.getUTCSeconds(),
  });
}

/**
 * Parses + validates an RRULE body; throws on what a reminder cannot repeat by.
 * That includes the rules `rrule` never comes back from, with the whole server
 * waiting: an INTERVAL that leads nowhere, and an hour its steps never meet
 * (`FREQ=HOURLY;INTERVAL=2;BYHOUR=1`, from an even hour).
 */
export function parseRule(rruleBody: string): ReturnType<typeof RRule.parseString> {
  const options = RRule.parseString(`RRULE:${rruleBody}`);
  const { freq, interval = 1, byhour, byminute, bysecond } = options;
  if (freq === undefined || !(freq <= RRule.HOURLY)) {
    throw new Error('RRULE must declare FREQ, hourly at the most');
  }
  if (!Number.isInteger(interval) || interval < 1) throw new Error('INTERVAL must be 1 or more');
  if (freq === RRule.HOURLY && byhour != null) {
    throw new Error('BYHOUR goes with FREQ=DAILY or longer');
  }
  const times = [byhour, byminute, bysecond].map((list) => [list ?? 0].flat().length);
  if (times.reduce((n, length) => n * length, 1) > MAX_TIMES) {
    throw new Error(`RRULE names more than ${MAX_TIMES} times`);
  }
  return options;
}

export function isValidRule(rruleBody: string): boolean {
  try {
    parseRule(rruleBody);
    return true;
  } catch {
    return false;
  }
}

/**
 * The rule in the wall-clock space it is expanded in, for what it falls on from
 * `from` on. Its end needs moving there too: RFC 5545 writes UNTIL as an
 * instant in UTC when the start has a time zone. A bare date is the whole of
 * that day, and a time without the Z is on the wall already.
 */
function wallRule(
  rruleBody: string,
  dtstart: Date,
  tz: string,
  from: Date,
): InstanceType<typeof RRule> {
  const parsed = parseRule(rruleBody);
  const until = parsed.until;
  if (until) {
    if (/UNTIL=\d{8}T\d{6}Z/.test(rruleBody)) parsed.until = toFakeUtc(until, tz);
    else if (/UNTIL=\d{8}(?!T)/.test(rruleBody)) {
      parsed.until = new Date(until.getTime() + DAY_MS - 1000);
    }
  }
  const { freq, interval = 1, count } = parsed;
  const start = toFakeUtc(dtstart, tz).getTime();
  // The years gone by are skipped in whole steps, unless their times count.
  const step = count ? 0 : (STEP_MS[freq ?? RRule.YEARLY] ?? 0) * interval;
  const gone = step && Math.max(0, Math.floor((toFakeUtc(from, tz).getTime() - start) / step));
  const rule = new RRule({ ...parsed, dtstart: new Date(start + gone * step) });
  // A rule may fall on no day at all (30 February; every seventh day from a
  // Tuesday, on Mondays), and rrule looks for it up to the year 9999. It reads
  // the interval twice at each step, and stops where it finds a 0.
  let reads = 0;
  Object.defineProperty(rule.options, 'interval', {
    get: () => (reads++ <= 2 * MAX_STEPS ? interval : 0),
  });
  return rule;
}

/**
 * Next occurrence strictly after `after`, expanded in the reminder's zone.
 * Returns null when the rule is exhausted (COUNT/UNTIL), falls on no day, or is
 * one that was stored before it was refused.
 */
export function nextOccurrence(opts: {
  rrule: string;
  dtstart: Date;
  timezone: string;
  after: Date;
}): Date | null {
  if (!isValidRule(opts.rrule)) return null;
  const rule = wallRule(opts.rrule, opts.dtstart, opts.timezone, opts.after);
  const fakeNext = rule.after(toFakeUtc(opts.after, opts.timezone), false);
  if (!fakeNext) return null;
  return fromFakeUtc(fakeNext, opts.timezone);
}

/**
 * The first moment a rule falls on, counted from the day it was given. That day
 * need not be one of the rule's: every Monday, set on a Thursday, starts the
 * Monday after (every second Monday, the one of the week after that), as on
 * Keep. A rule that ends before it begins leaves the day itself.
 */
export function firstOccurrence(opts: { rrule: string; dtstart: Date; timezone: string }): Date {
  // The expansion counts in whole seconds.
  const before = new Date(opts.dtstart.getTime() - 1000);
  const first = nextOccurrence({ ...opts, after: before });
  return first && first.getTime() - opts.dtstart.getTime() >= 1000 ? first : opts.dtstart;
}

/**
 * Every occurrence inside a window, same wall-clock strategy as the single
 * step above. `limit` caps a rule that would otherwise expand forever (an
 * hourly reminder over a year is 8,760 events nobody wants in a feed).
 */
export function occurrencesBetween(opts: {
  rrule: string;
  dtstart: Date;
  timezone: string;
  from: Date;
  to: Date;
  limit: number;
}): Date[] {
  return wallRule(opts.rrule, opts.dtstart, opts.timezone, opts.from)
    .between(toFakeUtc(opts.from, opts.timezone), toFakeUtc(opts.to, opts.timezone), true)
    .slice(0, opts.limit)
    .map((fake) => fromFakeUtc(fake, opts.timezone));
}
