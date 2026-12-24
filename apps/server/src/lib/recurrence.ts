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

/** Parses + validates an RRULE body; throws on unsupported input. */
export function parseRule(rruleBody: string): ReturnType<typeof RRule.parseString> {
  const options = RRule.parseString(`RRULE:${rruleBody}`);
  if (!options.freq && options.freq !== 0) throw new Error('RRULE must declare FREQ');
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
 * The rule in the wall-clock space it is expanded in. Its end needs moving
 * there too: RFC 5545 writes UNTIL as an instant in UTC when the start has a
 * time zone. A bare date is the whole of that day, and a time without the Z is
 * on the wall already.
 */
function wallRule(rruleBody: string, dtstart: Date, tz: string): InstanceType<typeof RRule> {
  const parsed = parseRule(rruleBody);
  const until = parsed.until;
  if (until) {
    if (/UNTIL=\d{8}T\d{6}Z/.test(rruleBody)) parsed.until = toFakeUtc(until, tz);
    else if (/UNTIL=\d{8}(?!T)/.test(rruleBody)) {
      parsed.until = new Date(until.getTime() + DAY_MS - 1000);
    }
  }
  return new RRule({ ...parsed, dtstart: toFakeUtc(dtstart, tz) });
}

/**
 * Next occurrence strictly after `after`, expanded in the reminder's zone.
 * Returns null when the rule is exhausted (COUNT/UNTIL).
 */
export function nextOccurrence(opts: {
  rrule: string;
  dtstart: Date;
  timezone: string;
  after: Date;
}): Date | null {
  const rule = wallRule(opts.rrule, opts.dtstart, opts.timezone);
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
  return wallRule(opts.rrule, opts.dtstart, opts.timezone)
    .between(toFakeUtc(opts.from, opts.timezone), toFakeUtc(opts.to, opts.timezone), true)
    .slice(0, opts.limit)
    .map((fake) => fromFakeUtc(fake, opts.timezone));
}
