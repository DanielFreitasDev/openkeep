import { describe, expect, it } from 'vitest';
import {
  firstOccurrence,
  isValidRule,
  nextOccurrence,
  occurrencesBetween,
  utcToWall,
  wallToUtc,
} from './recurrence.js';

const NY = 'America/New_York';
const SP = 'America/Sao_Paulo';

describe('wall/UTC conversion', () => {
  it('round-trips standard times', () => {
    const utc = wallToUtc(NY, { y: 2026, mo: 1, d: 15, h: 8, mi: 0, s: 0 });
    expect(utc.toISOString()).toBe('2026-01-15T13:00:00.000Z'); // EST = UTC-5
    expect(utcToWall(utc, NY)).toMatchObject({ h: 8, mi: 0 });
  });

  it('handles DST (EDT = UTC-4)', () => {
    const utc = wallToUtc(NY, { y: 2026, mo: 7, d: 15, h: 8, mi: 0, s: 0 });
    expect(utc.toISOString()).toBe('2026-07-15T12:00:00.000Z');
  });
});

describe('nextOccurrence', () => {
  const at = (iso: string) => new Date(iso);

  it('honors custom INTERVAL (every 2 weeks)', () => {
    const dtstart = wallToUtc(SP, { y: 2026, mo: 1, d: 5, h: 9, mi: 0, s: 0 });
    const next = nextOccurrence({
      rrule: 'FREQ=WEEKLY;INTERVAL=2',
      dtstart,
      timezone: SP,
      after: dtstart,
    });
    expect(utcToWall(next!, SP)).toMatchObject({ y: 2026, mo: 1, d: 19, h: 9, mi: 0 });

    const daily3 = nextOccurrence({
      rrule: 'FREQ=DAILY;INTERVAL=3',
      dtstart,
      timezone: SP,
      after: next!,
    });
    // Grid counts from dtstart: Jan 5 + 3-day steps → Jan 20 is the first after Jan 19.
    expect(utcToWall(daily3!, SP)).toMatchObject({ mo: 1, d: 20 });
  });

  it('daily keeps wall time across the spring-forward transition (NY, Mar 8 2026)', () => {
    // 08:00 NY daily. Mar 7 = EST (UTC-5) → 13:00Z; Mar 8 = EDT (UTC-4) → 12:00Z.
    const dtstart = wallToUtc(NY, { y: 2026, mo: 3, d: 6, h: 8, mi: 0, s: 0 });
    const afterMar7 = at('2026-03-07T14:00:00.000Z');
    const next = nextOccurrence({ rrule: 'FREQ=DAILY', dtstart, timezone: NY, after: afterMar7 });
    expect(next?.toISOString()).toBe('2026-03-08T12:00:00.000Z');
    expect(utcToWall(next!, NY)).toMatchObject({ h: 8, mi: 0 });
  });

  it('daily keeps wall time across fall-back (NY, Nov 1 2026)', () => {
    const dtstart = wallToUtc(NY, { y: 2026, mo: 10, d: 30, h: 8, mi: 0, s: 0 });
    const next = nextOccurrence({
      rrule: 'FREQ=DAILY',
      dtstart,
      timezone: NY,
      after: at('2026-10-31T13:00:00.000Z'),
    });
    // Nov 1 EST again (UTC-5) → 13:00Z.
    expect(next?.toISOString()).toBe('2026-11-01T13:00:00.000Z');
    expect(utcToWall(next!, NY)).toMatchObject({ h: 8 });
  });

  it('monthly on the 31st skips short months (RFC default)', () => {
    const dtstart = wallToUtc(SP, { y: 2026, mo: 1, d: 31, h: 9, mi: 0, s: 0 });
    const next = nextOccurrence({
      rrule: 'FREQ=MONTHLY',
      dtstart,
      timezone: SP,
      after: dtstart,
    });
    // February has no 31st → March 31.
    expect(utcToWall(next!, SP)).toMatchObject({ mo: 3, d: 31, h: 9 });
  });

  it('yearly Feb 29 only lands on leap years', () => {
    const dtstart = wallToUtc(SP, { y: 2024, mo: 2, d: 29, h: 10, mi: 0, s: 0 });
    const next = nextOccurrence({
      rrule: 'FREQ=YEARLY',
      dtstart,
      timezone: SP,
      after: at('2024-03-01T00:00:00.000Z'),
    });
    expect(utcToWall(next!, SP)).toMatchObject({ y: 2028, mo: 2, d: 29 });
  });

  it('weekly with interval', () => {
    const dtstart = wallToUtc(NY, { y: 2026, mo: 7, d: 6, h: 18, mi: 30, s: 0 }); // Monday
    const next = nextOccurrence({
      rrule: 'FREQ=WEEKLY;INTERVAL=2',
      dtstart,
      timezone: NY,
      after: at('2026-07-07T00:00:00.000Z'),
    });
    expect(utcToWall(next!, NY)).toMatchObject({ mo: 7, d: 20, h: 18, mi: 30 });
  });

  it('COUNT-limited rules exhaust to null', () => {
    const dtstart = wallToUtc(NY, { y: 2026, mo: 7, d: 1, h: 8, mi: 0, s: 0 });
    const next = nextOccurrence({
      rrule: 'FREQ=DAILY;COUNT=2',
      dtstart,
      timezone: NY,
      after: at('2026-07-02T13:00:00.000Z'),
    });
    expect(next).toBeNull();
  });

  // "hourly since 2001" is 220,000 hours to walk through, and none to skip.
  it.each([
    'FREQ=HOURLY;INTERVAL=5',
    'FREQ=DAILY',
    'FREQ=DAILY;INTERVAL=3;BYHOUR=7,19;BYMINUTE=15',
    'FREQ=DAILY;INTERVAL=2;BYDAY=MO,FR',
    'FREQ=WEEKLY;INTERVAL=3;BYDAY=SU,WE;WKST=SU',
    'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
    'FREQ=MONTHLY;INTERVAL=5',
    'FREQ=YEARLY;INTERVAL=3',
  ])('skips the years gone by of %s, and lands where a walk through them does', (rrule) => {
    const dtstart = wallToUtc(NY, { y: 2023, mo: 11, d: 3, h: 9, mi: 40, s: 0 });
    for (const after of ['2025-03-09T06:59:59Z', '2026-07-19T13:40:00Z', '2027-01-01T00:00:00Z']) {
      const from = { dtstart, timezone: NY, after: at(after) };
      // What is counted is walked through from its first day.
      const walked = nextOccurrence({ rrule: `${rrule};COUNT=30000`, ...from });
      expect(walked).not.toBeNull();
      expect(nextOccurrence({ rrule, ...from })).toEqual(walked);
    }
  });

  it('goes on for a rule set many years ago', () => {
    const dtstart = wallToUtc(SP, { y: 2001, mo: 1, d: 1, h: 8, mi: 5, s: 0 });
    const after = at('2026-12-23T12:00:00.000Z');
    const next = nextOccurrence({ rrule: 'FREQ=HOURLY', dtstart, timezone: SP, after });
    expect(next?.toISOString()).toBe('2026-12-23T12:05:00.000Z');
  });

  // Each of these kept the server from answering anybody: for half a minute, or for good.
  it.each([
    'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30',
    'FREQ=DAILY;INTERVAL=7;BYDAY=MO',
    'FREQ=HOURLY;BYMONTH=4;BYMONTHDAY=31',
    'FREQ=HOURLY;INTERVAL=2;BYHOUR=1',
    'FREQ=DAILY;INTERVAL=-1',
    'FREQ=DAILY;INTERVAL=soon',
    'FREQ=SECONDLY;BYMONTH=2;BYMONTHDAY=30',
  ])('gives up on %s, which never comes', (rrule) => {
    const tuesday = at('2026-12-22T08:00:00.000Z');
    expect(nextOccurrence({ rrule, dtstart: tuesday, timezone: 'UTC', after: tuesday })).toBeNull();
  });

  it('validates rule strings', () => {
    expect(isValidRule('FREQ=DAILY;INTERVAL=3')).toBe(true);
    expect(isValidRule('gibberish')).toBe(false);
    expect(isValidRule('INTERVAL=2')).toBe(false);
  });

  it('takes no rule that repeats more often than hourly, or leads nowhere', () => {
    expect(isValidRule('FREQ=HOURLY;BYMINUTE=0,15,30,45')).toBe(true);
    expect(isValidRule('FREQ=DAILY;BYHOUR=9,13;BYMINUTE=30')).toBe(true);
    expect(isValidRule('FREQ=MINUTELY;INTERVAL=30')).toBe(false);
    expect(isValidRule('FREQ=SECONDLY')).toBe(false);
    expect(isValidRule('FREQ=HOURLY;BYHOUR=9')).toBe(false);
    expect(isValidRule('FREQ=DAILY;INTERVAL=0')).toBe(false);
    const minutes = Array.from({ length: 60 }, (_, i) => i).join(',');
    expect(isValidRule(`FREQ=DAILY;BYHOUR=9,10;BYMINUTE=${minutes}`)).toBe(false);
  });
});

describe('where a rule ends', () => {
  // Three evenings at 22:00 in Sao Paulo, which are 01:00 of the next day in UTC.
  const dtstart = wallToUtc(SP, { y: 2026, mo: 12, d: 21, h: 22, mi: 0, s: 0 });
  const days = (rrule: string) =>
    occurrencesBetween({
      rrule,
      dtstart,
      timezone: SP,
      from: dtstart,
      to: new Date(dtstart.getTime() + 30 * 86_400_000),
      limit: 100,
    }).map((d) => utcToWall(d, SP).d);

  it('reads UNTIL as the instant it is, not as a time on the wall', () => {
    // The end of 23 December there: 02:59:59 of the 24th in UTC.
    expect(days('FREQ=DAILY;UNTIL=20261224T025959Z')).toEqual([21, 22, 23]);
    // An hour before the third evening's 22:00.
    expect(days('FREQ=DAILY;UNTIL=20261224T000000Z')).toEqual([21, 22]);
  });

  it('counts a bare date to the end of that day', () => {
    expect(days('FREQ=DAILY;UNTIL=20261223')).toEqual([21, 22, 23]);
  });

  it('takes a time without a zone as the one on the wall', () => {
    expect(days('FREQ=DAILY;UNTIL=20261222T220000')).toEqual([21, 22]);
  });
});

describe('firstOccurrence', () => {
  // Thursday, 24 December 2026, 10:00 in Sao Paulo (measured on Keep that week).
  const dtstart = wallToUtc(SP, { y: 2026, mo: 12, d: 24, h: 10, mi: 0, s: 0 });
  const first = (rrule: string) => {
    const w = utcToWall(firstOccurrence({ rrule, dtstart, timezone: SP }), SP);
    return `${w.y}-${w.mo}-${w.d} ${w.h}:${w.mi}`;
  };

  it('is the day itself when the rule falls on it', () => {
    expect(first('FREQ=DAILY')).toBe('2026-12-24 10:0');
    expect(first('FREQ=WEEKLY;BYDAY=MO,TH')).toBe('2026-12-24 10:0');
    expect(first('FREQ=MONTHLY;BYDAY=4TH')).toBe('2026-12-24 10:0');
  });

  it('is the next day the rule falls on otherwise', () => {
    expect(first('FREQ=WEEKLY;BYDAY=MO')).toBe('2026-12-28 10:0');
    expect(first('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO')).toBe('2027-1-4 10:0');
    expect(first('FREQ=MONTHLY;BYMONTHDAY=-1')).toBe('2026-12-31 10:0');
  });

  it('keeps the moment it was given, to the millisecond, when it is that one', () => {
    const at = new Date('2026-12-24T13:00:00.789Z');
    expect(firstOccurrence({ rrule: 'FREQ=DAILY', dtstart: at, timezone: SP })).toEqual(at);
  });

  it('leaves the day itself when the rule ends before it begins', () => {
    expect(first('FREQ=WEEKLY;BYDAY=MO;UNTIL=20261226T000000Z')).toBe('2026-12-24 10:0');
  });
});

describe('wallToUtc — the two daylight-saving edge cases (RFC 5545)', () => {
  const BERLIN = 'Europe/Berlin';

  it('reads a time that never happens with the offset before the gap', () => {
    // 02:30 on 2026-03-08 in New York does not exist; it is 03:30 EDT, not 01:30 EST.
    expect(wallToUtc(NY, { y: 2026, mo: 3, d: 8, h: 2, mi: 30, s: 0 }).toISOString()).toBe(
      '2026-03-08T07:30:00.000Z',
    );
    // Same shape east of Greenwich: 02:30 on 2026-03-29 in Berlin is 03:30 CEST.
    expect(wallToUtc(BERLIN, { y: 2026, mo: 3, d: 29, h: 2, mi: 30, s: 0 }).toISOString()).toBe(
      '2026-03-29T01:30:00.000Z',
    );
    // Sao Paulo's last gap, at midnight: 00:30 on 2018-11-04 stays on that day.
    expect(wallToUtc(SP, { y: 2018, mo: 11, d: 4, h: 0, mi: 30, s: 0 }).toISOString()).toBe(
      '2018-11-04T03:30:00.000Z',
    );
  });

  it('picks the first of a time that happens twice', () => {
    expect(wallToUtc(NY, { y: 2026, mo: 11, d: 1, h: 1, mi: 30, s: 0 }).toISOString()).toBe(
      '2026-11-01T05:30:00.000Z',
    );
    expect(wallToUtc(BERLIN, { y: 2026, mo: 10, d: 25, h: 2, mi: 30, s: 0 }).toISOString()).toBe(
      '2026-10-25T00:30:00.000Z',
    );
  });
});
