import { describe, expect, it } from 'vitest';
import {
  type DayTimes,
  formatDay,
  freshMoment,
  menuMoments,
  parseDay,
  parseTime,
} from './reminder-time.js';

const TIMES: DayTimes = { morning: '08:00', afternoon: '13:00', evening: '18:00' };
const local = (text: string) => new Date(text);
/** Compared as local wall time, whatever zone the tests run in. */
const wall = (d: Date | null) =>
  d &&
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

describe('the moments of the menu', () => {
  // 2026-12-23 is a Wednesday.
  it('offers this evening, tomorrow morning and Monday morning', () => {
    const m = menuMoments(local('2026-12-23T09:10'), TIMES);
    expect(wall(m.laterToday)).toBe('2026-12-23 18:00');
    expect(wall(m.tomorrow)).toBe('2026-12-24 08:00');
    expect(wall(m.nextWeek)).toBe('2026-12-28 08:00');
  });

  it('drops "later today" once the evening’s hour has come', () => {
    expect(menuMoments(local('2026-12-23T17:59'), TIMES).laterToday).not.toBeNull();
    expect(menuMoments(local('2026-12-23T18:00'), TIMES).laterToday).toBeNull();
  });

  it('takes next week’s Monday: seven days on from a Monday, eight from a Sunday', () => {
    expect(wall(menuMoments(local('2026-12-21T09:00'), TIMES).nextWeek)).toBe('2026-12-28 08:00');
    expect(wall(menuMoments(local('2026-12-26T09:00'), TIMES).nextWeek)).toBe('2026-12-28 08:00');
    expect(wall(menuMoments(local('2026-12-27T09:00'), TIMES).nextWeek)).toBe('2027-01-04 08:00');
  });
});

describe('what a new reminder starts from', () => {
  const fresh = (now: string) => wall(freshMoment(local(now), TIMES));

  it('is three hours on, to the nearest half hour', () => {
    expect(fresh('2026-12-23T04:14')).toBe('2026-12-23 07:00');
    expect(fresh('2026-12-23T04:15')).toBe('2026-12-23 07:30');
    expect(fresh('2026-12-23T04:44')).toBe('2026-12-23 07:30');
    expect(fresh('2026-12-23T04:45')).toBe('2026-12-23 08:00');
  });

  it('is tomorrow morning once the evening has come', () => {
    expect(fresh('2026-12-23T17:59')).toBe('2026-12-23 21:00');
    expect(fresh('2026-12-23T18:00')).toBe('2026-12-24 08:00');
  });

  it('is tomorrow morning when three hours on is tomorrow', () => {
    const late = { ...TIMES, evening: '23:00' };
    expect(wall(freshMoment(local('2026-12-23T20:59'), late))).toBe('2026-12-24 00:00');
    expect(wall(freshMoment(local('2026-12-23T21:00'), late))).toBe('2026-12-24 08:00');
  });
});

describe('a typed time', () => {
  it.each([
    ['9', '09:00'],
    ['09:05', '09:05'],
    ['930', '09:30'],
    ['1530', '15:30'],
    ['21h15', '21:15'],
    ['9h', '09:00'],
    ['9 pm', '21:00'],
    ['9p', '21:00'],
    ['12 am', '00:00'],
    ['12 pm', '12:00'],
    ['8:00\u202fAM', '08:00'],
    ['21 pm', '21:00'],
  ])('%s is %s', (typed, time) => {
    expect(parseTime(typed, 'en')).toBe(time);
  });

  it('reads the halves of the day in Spanish, with or without the dots', () => {
    expect(parseTime('9 p. m.', 'es')).toBe('21:00');
    expect(parseTime('9 pm', 'es')).toBe('21:00');
    expect(parseTime('12 a. m.', 'es')).toBe('00:00');
  });

  it.each(['', 'abc', '25:00', '9:75', '2460', 'noon'])('"%s" is not one', (typed) => {
    expect(parseTime(typed, 'en')).toBeNull();
  });
});

describe('a typed day', () => {
  const day = (text: string, lang: string) => wall(parseDay(text, lang))?.slice(0, 10) ?? null;

  it('reads the language’s short date', () => {
    expect(day('12/31/2026', 'en')).toBe('2026-12-31');
    expect(day('31/12/2026', 'pt-BR')).toBe('2026-12-31');
    expect(day('1/2/27', 'es')).toBe('2027-02-01');
  });

  it.each(['en', 'pt-BR', 'es'])(
    'reads back what the field shows, every month of a year (%s)',
    (lang) => {
      for (let month = 0; month < 12; month++) {
        const date = new Date(2027, month, 28);
        expect(parseDay(formatDay(date, lang), lang)).toEqual(date);
      }
    },
  );

  it.each(['', 'xyz', '31/12', '32/12/2026', '31/02/2026', 'dez 2026'])(
    '"%s" is not one',
    (typed) => {
      expect(parseDay(typed, 'pt-BR')).toBeNull();
    },
  );
});
