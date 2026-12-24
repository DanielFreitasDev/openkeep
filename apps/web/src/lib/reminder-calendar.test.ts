import type { ReminderOccurrence } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  dayKeyOf,
  dayTitle,
  firstDayOfWeek,
  groupByDay,
  monthCells,
  monthTitle,
  noteCaption,
  queryWindow,
  weekdayNames,
} from './reminder-calendar.js';

const keys = (cells: { key: string }[]) => cells.map((c) => c.key);

describe('monthCells', () => {
  it('starts on the locale week start and pads to whole weeks', () => {
    // December 2026 begins on a Tuesday and ends on a Thursday.
    const sunday = monthCells(2026, 11, 0);
    expect(sunday).toHaveLength(35);
    expect(sunday[0]?.key).toBe('2026-11-29');
    expect(sunday[34]?.key).toBe('2027-01-02');
    const monday = monthCells(2026, 11, 1);
    expect(monday[0]?.key).toBe('2026-11-30');
    expect(monday).toHaveLength(35);
    expect(monday.filter((c) => c.inMonth)).toHaveLength(31);
  });

  it('grows to six weeks when the month needs them, and shrinks to four', () => {
    // March 2026 starts on a Sunday: with a Monday start it spills into six rows.
    expect(monthCells(2026, 2, 1)).toHaveLength(42);
    // February 2026 starts on a Sunday: exactly four Sunday-start weeks.
    const feb = monthCells(2026, 1, 0);
    expect(feb).toHaveLength(28);
    expect(feb[0]?.key).toBe('2026-02-01');
    expect(feb.every((c) => c.inMonth)).toBe(true);
  });

  it('handles leap day and year boundaries', () => {
    const feb2028 = monthCells(2028, 1, 0);
    expect(keys(feb2028)).toContain('2028-02-29');
    expect(feb2028.filter((c) => c.inMonth)).toHaveLength(29);
    const jan2027 = monthCells(2027, 0, 0);
    expect(jan2027[0]?.key).toBe('2026-12-27');
    expect(jan2027[0]?.inMonth).toBe(false);
    const dec = monthCells(2026, 11, 0);
    expect(dec[dec.length - 1]?.key).toBe('2027-01-02');
  });

  it('never repeats or skips a day', () => {
    const all = keys(monthCells(2026, 9, 1));
    expect(new Set(all).size).toBe(all.length);
    for (let i = 1; i < all.length; i++) expect(addDays(all[i - 1]!, 1)).toBe(all[i]);
  });
});

describe('day arithmetic', () => {
  it('moves across month, year and leap boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-19', 7)).toBe('2026-12-26');
  });

  it('clamps the day when a month is shorter', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
  });
});

describe('firstDayOfWeek', () => {
  it('follows the locale', () => {
    expect(firstDayOfWeek('en-US')).toBe(0);
    expect(firstDayOfWeek('en')).toBe(0);
    expect(firstDayOfWeek('pt-BR')).toBe(0);
    expect(firstDayOfWeek('de-DE')).toBe(1);
    expect(firstDayOfWeek('en-GB')).toBe(1);
  });

  it('does not throw on a malformed tag', () => {
    expect(() => firstDayOfWeek('not a locale')).not.toThrow();
  });
});

describe('names', () => {
  it('lists weekdays from the week start, localized', () => {
    expect(weekdayNames('en-US', 0, 'short')).toEqual([
      'Sun',
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
    ]);
    expect(weekdayNames('en-US', 1, 'long')[0]).toBe('Monday');
    expect(weekdayNames('pt-BR', 0, 'long')[0]).toBe('domingo');
  });

  it('names months and days in the locale, whatever zone the browser is in', () => {
    expect(monthTitle('en-US', 2026, 11)).toBe('December 2026');
    expect(monthTitle('pt-BR', 2026, 11)).toBe('dezembro de 2026');
    expect(dayTitle('en-US', '2026-12-19')).toBe('Saturday, December 19, 2026');
    expect(dayTitle('pt-BR', '2026-12-19')).toBe('sábado, 19 de dezembro de 2026');
  });
});

describe('queryWindow', () => {
  it('covers every day of the grid for every UTC offset from −12 to +14', () => {
    const cells = monthCells(2026, 11, 0);
    const { from, to } = queryWindow(cells);
    // Kiritimati (UTC+14) midnight of the first cell, and Baker Island (UTC−12) end of the last.
    expect(Date.parse(from)).toBeLessThanOrEqual(Date.parse('2026-11-29T00:00:00+14:00'));
    expect(Date.parse(to)).toBeGreaterThanOrEqual(Date.parse('2027-01-03T00:00:00-12:00'));
    expect(Date.parse(to) - Date.parse(from)).toBeLessThan(100 * 24 * 3600 * 1000);
  });
});

describe('dayKeyOf — which day an instant falls on for the viewer', () => {
  it('uses the viewer zone, not UTC', () => {
    const at = '2026-12-20T01:30:00.000Z';
    expect(dayKeyOf(at, 'UTC')).toBe('2026-12-20');
    expect(dayKeyOf(at, 'America/Sao_Paulo')).toBe('2026-12-19'); // 22:30 the evening before
    expect(dayKeyOf(at, 'Asia/Tokyo')).toBe('2026-12-20');
    expect(dayKeyOf(at, 'Pacific/Kiritimati')).toBe('2026-12-20');
  });

  it('puts an instant a minute either side of local midnight on the right days, across DST', () => {
    // Sao Paulo, last DST night (clocks went forward 00:00 → 01:00 on 2018-11-04).
    expect(dayKeyOf('2018-11-04T02:59:00.000Z', 'America/Sao_Paulo')).toBe('2018-11-03');
    expect(dayKeyOf('2018-11-04T03:00:00.000Z', 'America/Sao_Paulo')).toBe('2018-11-04');
    // New York, spring forward: 23:30 EST on Mar 7 is 04:30Z Mar 8; the day ends at 04:00Z + 24h − 1h.
    expect(dayKeyOf('2026-03-08T04:30:00.000Z', 'America/New_York')).toBe('2026-03-07');
    expect(dayKeyOf('2026-03-09T03:59:00.000Z', 'America/New_York')).toBe('2026-03-08');
    expect(dayKeyOf('2026-03-09T04:00:00.000Z', 'America/New_York')).toBe('2026-03-09');
    // Berlin, fall back (25 hours long).
    expect(dayKeyOf('2026-10-25T21:59:00.000Z', 'Europe/Berlin')).toBe('2026-10-25');
    expect(dayKeyOf('2026-10-25T23:00:00.000Z', 'Europe/Berlin')).toBe('2026-10-26');
  });
});

describe('groupByDay', () => {
  const occ = (noteId: string, at: string): ReminderOccurrence => ({
    noteId,
    at,
    day: null,
    done: false,
    completed: false,
    snoozed: false,
    recurring: false,
  });

  it('files entries under the viewer day and orders them by time', () => {
    const grouped = groupByDay(
      [
        occ('b', '2026-12-20T02:00:00.000Z'),
        occ('a', '2026-12-19T12:00:00.000Z'),
        occ('c', '2026-12-20T01:00:00.000Z'),
      ],
      'America/Sao_Paulo',
    );
    expect([...grouped.keys()]).toEqual(['2026-12-19']);
    expect(grouped.get('2026-12-19')?.map((o) => o.noteId)).toEqual(['a', 'c', 'b']);
    const tokyo = groupByDay(
      [occ('a', '2026-12-19T12:00:00.000Z'), occ('c', '2026-12-19T16:00:00.000Z')],
      'Asia/Tokyo',
    );
    expect([...tokyo.keys()]).toEqual(['2026-12-19', '2026-12-20']);
  });

  it('files a whole day under its own date, ahead of the entries with a time', () => {
    const grouped = groupByDay(
      [
        occ('timed', '2026-12-19T11:00:00.000Z'),
        // Nine in the morning of the 19th in Auckland is still the 18th in São Paulo.
        { ...occ('whole', '2026-12-18T20:00:00.000Z'), day: '2026-12-19' },
      ],
      'America/Sao_Paulo',
    );
    expect([...grouped.keys()]).toEqual(['2026-12-19']);
    expect(grouped.get('2026-12-19')?.map((o) => o.noteId)).toEqual(['whole', 'timed']);
  });
});

describe('noteCaption', () => {
  const base = { title: '', bodyHtml: '', items: [] };
  it('prefers the title, then the first item, then the first line of the body', () => {
    expect(noteCaption({ ...base, title: '  Dentist ' })).toBe('Dentist');
    expect(
      noteCaption({
        ...base,
        items: [
          { id: 'x', text: ' ', html: '', checked: false, indent: 0, position: 'a' },
          { id: 'y', text: 'Milk', html: '', checked: false, indent: 0, position: 'b' },
        ],
      }),
    ).toBe('Milk');
    expect(noteCaption({ ...base, bodyHtml: '<p></p><p>Call &amp; confirm</p><p>later</p>' })).toBe(
      'Call & confirm',
    );
    expect(noteCaption(base)).toBe('');
  });
});
