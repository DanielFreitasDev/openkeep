import { describe, expect, it } from 'vitest';
import { wallToUtc } from '../../lib/recurrence.js';
import { expandReminder, type ReminderSource } from './occurrences.js';

const NY = 'America/New_York';
const SP = 'America/Sao_Paulo';
const BERLIN = 'Europe/Berlin';

type Wall = [y: number, mo: number, d: number, h: number, mi: number];

/** A recurring reminder anchored at a wall-clock time in `tz`. */
function rule(tz: string, [y, mo, d, h, mi]: Wall, rrule: string): ReminderSource {
  const dtstart = wallToUtc(tz, { y, mo, d, h, mi, s: 0 });
  return {
    remindAt: dtstart,
    rrule,
    dtstart,
    timezone: tz,
    snoozedUntil: null,
    rangAt: null,
    done: false,
  };
}

/** The instants of every occurrence in `[from, to)`. */
function instants(r: ReminderSource, from: string, to: string, limit = 500): string[] {
  return expandReminder(r, new Date(from), new Date(to), limit).occurrences.map((o) =>
    o.at.toISOString(),
  );
}

describe('expandReminder — month boundaries and leap years', () => {
  it('skips months that lack the day: monthly on the 31st (Berlin, across DST)', () => {
    const r = rule(BERLIN, [2026, 1, 31, 9, 0], 'FREQ=MONTHLY');
    expect(instants(r, '2026-01-01T00:00:00Z', '2026-06-01T00:00:00Z')).toEqual([
      '2026-01-31T08:00:00.000Z', // CET, UTC+1
      '2026-03-31T07:00:00.000Z', // CEST, UTC+2
      '2026-05-31T07:00:00.000Z',
    ]);
  });

  it('keeps a window that straddles two months whole', () => {
    const r = rule(NY, [2026, 1, 30, 20, 0], 'FREQ=DAILY');
    expect(instants(r, '2026-01-31T00:00:00Z', '2026-02-03T00:00:00Z')).toEqual([
      '2026-01-31T01:00:00.000Z',
      '2026-02-01T01:00:00.000Z',
      '2026-02-02T01:00:00.000Z',
    ]);
  });

  it('lands yearly Feb 29 only on leap years', () => {
    const r = rule(NY, [2024, 2, 29, 10, 0], 'FREQ=YEARLY');
    expect(instants(r, '2025-01-01T00:00:00Z', '2029-01-01T00:00:00Z')).toEqual([
      '2028-02-29T15:00:00.000Z',
    ]);
    expect(instants(r, '2024-01-01T00:00:00Z', '2024-03-01T00:00:00Z')).toEqual([
      '2024-02-29T15:00:00.000Z',
    ]);
  });

  it('has a Feb 29 in a daily rule in 2028 and none in 2026', () => {
    const leap = rule(NY, [2028, 2, 27, 22, 0], 'FREQ=DAILY');
    expect(instants(leap, '2028-02-28T00:00:00Z', '2028-03-03T00:00:00Z')).toEqual([
      '2028-02-28T03:00:00.000Z',
      '2028-02-29T03:00:00.000Z',
      '2028-03-01T03:00:00.000Z',
      '2028-03-02T03:00:00.000Z',
    ]);
    const plain = rule(NY, [2026, 2, 27, 22, 0], 'FREQ=DAILY');
    expect(instants(plain, '2026-02-28T00:00:00Z', '2026-03-03T00:00:00Z')).toEqual([
      '2026-02-28T03:00:00.000Z',
      '2026-03-01T03:00:00.000Z',
      '2026-03-02T03:00:00.000Z',
    ]);
  });
});

describe('expandReminder — daylight saving', () => {
  it('Sao Paulo 2018: the last spring-forward moves 09:00 from 12:00Z to 11:00Z', () => {
    const r = rule(SP, [2018, 11, 1, 9, 0], 'FREQ=DAILY');
    expect(instants(r, '2018-11-02T00:00:00Z', '2018-11-06T00:00:00Z')).toEqual([
      '2018-11-02T12:00:00.000Z', // UTC-3
      '2018-11-03T12:00:00.000Z',
      '2018-11-04T11:00:00.000Z', // DST began that midnight: UTC-2
      '2018-11-05T11:00:00.000Z',
    ]);
  });

  it('Sao Paulo 2019: the last fall-back returns 09:00 to 12:00Z', () => {
    const r = rule(SP, [2019, 2, 14, 9, 0], 'FREQ=DAILY');
    expect(instants(r, '2019-02-15T00:00:00Z', '2019-02-19T00:00:00Z')).toEqual([
      '2019-02-15T11:00:00.000Z',
      '2019-02-16T11:00:00.000Z',
      '2019-02-17T12:00:00.000Z',
      '2019-02-18T12:00:00.000Z',
    ]);
  });

  it('Sao Paulo, after DST was abolished: November no longer shifts', () => {
    const r = rule(SP, [2019, 11, 2, 9, 0], 'FREQ=DAILY');
    expect(instants(r, '2019-11-03T00:00:00Z', '2019-11-05T00:00:00Z')).toEqual([
      '2019-11-03T12:00:00.000Z',
      '2019-11-04T12:00:00.000Z',
    ]);
  });

  it('Sao Paulo: 00:30 does not exist the night DST began, and stays on its day', () => {
    const r = rule(SP, [2018, 11, 1, 0, 30], 'FREQ=DAILY');
    expect(instants(r, '2018-11-03T00:00:00Z', '2018-11-06T00:00:00Z')).toEqual([
      '2018-11-03T03:30:00.000Z',
      '2018-11-04T03:30:00.000Z', // 01:30 at UTC-2: the gap is skipped forward, not back to Nov 3
      '2018-11-05T02:30:00.000Z',
    ]);
  });

  it('Sao Paulo: 23:30 happens twice the night DST ended; the first one counts', () => {
    const r = rule(SP, [2019, 2, 15, 23, 30], 'FREQ=DAILY');
    expect(instants(r, '2019-02-16T00:00:00Z', '2019-02-19T00:00:00Z')).toEqual([
      '2019-02-16T01:30:00.000Z',
      '2019-02-17T01:30:00.000Z',
      '2019-02-18T02:30:00.000Z',
    ]);
  });

  it('New York: 08:00 keeps its wall time over spring-forward (Mar 8 2026)', () => {
    const r = rule(NY, [2026, 3, 6, 8, 0], 'FREQ=DAILY');
    expect(instants(r, '2026-03-07T00:00:00Z', '2026-03-10T00:00:00Z')).toEqual([
      '2026-03-07T13:00:00.000Z',
      '2026-03-08T12:00:00.000Z',
      '2026-03-09T12:00:00.000Z',
    ]);
  });

  it('New York: 02:30 does not exist on Mar 8 2026; it becomes 03:30 EDT, not 01:30', () => {
    const r = rule(NY, [2026, 3, 6, 2, 30], 'FREQ=DAILY');
    expect(instants(r, '2026-03-07T00:00:00Z', '2026-03-10T00:00:00Z')).toEqual([
      '2026-03-07T07:30:00.000Z',
      '2026-03-08T07:30:00.000Z',
      '2026-03-09T06:30:00.000Z',
    ]);
  });

  it('New York: 01:30 happens twice on Nov 1 2026; it fires once, at the first', () => {
    const r = rule(NY, [2026, 10, 30, 1, 30], 'FREQ=DAILY');
    expect(instants(r, '2026-10-31T00:00:00Z', '2026-11-03T00:00:00Z')).toEqual([
      '2026-10-31T05:30:00.000Z',
      '2026-11-01T05:30:00.000Z',
      '2026-11-02T06:30:00.000Z',
    ]);
  });

  it('Berlin: weekly Sunday 10:00 across the last Sunday of March', () => {
    const r = rule(BERLIN, [2026, 3, 22, 10, 0], 'FREQ=WEEKLY;BYDAY=SU');
    expect(instants(r, '2026-03-22T00:00:00Z', '2026-04-06T00:00:00Z')).toEqual([
      '2026-03-22T09:00:00.000Z',
      '2026-03-29T08:00:00.000Z',
      '2026-04-05T08:00:00.000Z',
    ]);
  });

  it('Berlin: 02:30 is skipped forward on Mar 29 2026 and first-of-two on Oct 25', () => {
    const spring = rule(BERLIN, [2026, 3, 27, 2, 30], 'FREQ=DAILY');
    expect(instants(spring, '2026-03-28T00:00:00Z', '2026-03-31T00:00:00Z')).toEqual([
      '2026-03-28T01:30:00.000Z',
      '2026-03-29T01:30:00.000Z', // 03:30 CEST
      '2026-03-30T00:30:00.000Z',
    ]);
    const fall = rule(BERLIN, [2026, 10, 24, 2, 30], 'FREQ=DAILY');
    expect(instants(fall, '2026-10-25T00:00:00Z', '2026-10-28T00:00:00Z')).toEqual([
      '2026-10-25T00:30:00.000Z',
      '2026-10-26T01:30:00.000Z',
      '2026-10-27T01:30:00.000Z',
    ]);
  });
});

describe('expandReminder — window, state and limits', () => {
  const utc = (rrule: string | null, extra: Partial<ReminderSource> = {}): ReminderSource => {
    const dtstart = new Date('2026-01-01T12:00:00Z');
    return {
      remindAt: dtstart,
      rrule,
      dtstart,
      timezone: 'UTC',
      snoozedUntil: null,
      rangAt: null,
      done: false,
      ...extra,
    };
  };

  it('includes the start of the window and excludes its end', () => {
    expect(instants(utc('FREQ=DAILY'), '2026-01-02T12:00:00Z', '2026-01-04T12:00:00Z')).toEqual([
      '2026-01-02T12:00:00.000Z',
      '2026-01-03T12:00:00.000Z',
    ]);
    const once = utc(null);
    expect(instants(once, '2026-01-01T12:00:00Z', '2026-01-02T00:00:00Z')).toHaveLength(1);
    expect(instants(once, '2025-12-31T00:00:00Z', '2026-01-01T12:00:00Z')).toHaveLength(0);
  });

  it('has nothing before the anchor', () => {
    expect(instants(utc('FREQ=DAILY'), '2025-12-01T00:00:00Z', '2026-01-01T00:00:00Z')).toEqual([]);
  });

  it('stops at COUNT and carries the done flag on every occurrence', () => {
    const r = utc('FREQ=DAILY;COUNT=3', { done: true });
    const { occurrences, truncated } = expandReminder(
      r,
      new Date('2026-01-01T00:00:00Z'),
      new Date('2026-03-01T00:00:00Z'),
      500,
    );
    expect(occurrences.map((o) => o.at.toISOString())).toEqual([
      '2026-01-01T12:00:00.000Z',
      '2026-01-02T12:00:00.000Z',
      '2026-01-03T12:00:00.000Z',
    ]);
    expect(occurrences.every((o) => o.done && !o.snoozed)).toBe(true);
    expect(truncated).toBe(false);
  });

  it('shows a snoozed one-shot at its snoozed time only', () => {
    const r = utc(null, { snoozedUntil: new Date('2026-01-05T08:00:00Z') });
    expect(instants(r, '2026-01-01T00:00:00Z', '2026-01-03T00:00:00Z')).toEqual([]);
    const { occurrences } = expandReminder(
      r,
      new Date('2026-01-04T00:00:00Z'),
      new Date('2026-01-06T00:00:00Z'),
      10,
    );
    expect(occurrences).toEqual([
      { at: new Date('2026-01-05T08:00:00Z'), done: false, snoozed: true },
    ]);
  });

  it('leaves a one-shot that was put off where it rang', () => {
    const r = utc(null, { rangAt: new Date('2026-01-05T08:00:00Z'), done: true });
    expect(instants(r, '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z')).toEqual([
      '2026-01-05T08:00:00.000Z',
    ]);
  });

  it('snoozing a recurring reminder swallows the occurrences it jumps over', () => {
    const r = utc('FREQ=DAILY', {
      remindAt: new Date('2026-01-10T12:00:00Z'),
      snoozedUntil: new Date('2026-01-12T15:00:00Z'),
    });
    const { occurrences } = expandReminder(
      r,
      new Date('2026-01-09T00:00:00Z'),
      new Date('2026-01-14T00:00:00Z'),
      50,
    );
    expect(occurrences.map((o) => [o.at.toISOString(), o.snoozed])).toEqual([
      ['2026-01-09T12:00:00.000Z', false],
      ['2026-01-12T15:00:00.000Z', true],
      ['2026-01-13T12:00:00.000Z', false],
    ]);
  });

  it('keeps the next scheduled occurrence when the snooze ends before it', () => {
    const r = utc('FREQ=DAILY', {
      remindAt: new Date('2026-01-10T12:00:00Z'),
      snoozedUntil: new Date('2026-01-09T20:00:00Z'),
    });
    expect(instants(r, '2026-01-09T00:00:00Z', '2026-01-11T00:00:00Z')).toEqual([
      '2026-01-09T12:00:00.000Z',
      '2026-01-09T20:00:00.000Z',
      '2026-01-10T12:00:00.000Z',
    ]);
  });

  it('flags a window that ran into the per-reminder cap', () => {
    const hourly = utc('FREQ=HOURLY');
    const from = new Date('2026-01-01T00:00:00Z');
    const to = new Date('2026-01-02T00:00:00Z'); // 12 occurrences in the window
    const capped = expandReminder(hourly, from, to, 5);
    expect(capped.occurrences).toHaveLength(5);
    expect(capped.truncated).toBe(true);
    const exact = expandReminder(hourly, from, to, 12);
    expect(exact.occurrences).toHaveLength(12);
    expect(exact.truncated).toBe(false);
  });

  it('answers with nothing for a rule the expander rejects', () => {
    expect(instants(utc('gibberish'), '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z')).toEqual([]);
  });
});
