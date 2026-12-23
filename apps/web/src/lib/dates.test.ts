import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatCreatedTooltip,
  formatEdited,
  formatHistoryStamp,
  formatReminderDay,
  formatReminderTime,
  reminderDay,
} from './dates.js';

/** Frozen clock: Tue 2026-07-28 15:00 local. */
const NOW = new Date(2026, 6, 28, 15, 0, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const iso = (d: Date) => d.toISOString();

describe('formatEdited (Keep relative rules)', () => {
  it('shows only the time for today', () => {
    const today = new Date(2026, 6, 28, 9, 5);
    expect(formatEdited(iso(today), 'en')).toBe('9:05\u202fAM');
    expect(formatEdited(iso(today), 'pt-BR')).toBe('09:05');
  });

  it('prefixes yesterday in each language', () => {
    const yesterday = new Date(2026, 6, 27, 22, 30);
    expect(formatEdited(iso(yesterday), 'en')).toBe('yesterday, 10:30\u202fPM');
    expect(formatEdited(iso(yesterday), 'pt-BR')).toBe('ontem, 22:30');
  });

  it('shows day + month within the current year, localized', () => {
    const march = new Date(2026, 2, 14, 10, 0);
    expect(formatEdited(iso(march), 'en')).toBe('14 Mar');
    expect(formatEdited(iso(march), 'pt-BR')).toBe('14 mar');
  });

  it('adds the year for older dates', () => {
    const old = new Date(2024, 11, 25, 10, 0);
    expect(formatEdited(iso(old), 'en')).toBe('25 Dec 2024');
    expect(formatEdited(iso(old), 'pt-BR')).toBe('25 dez 2024');
  });
});

describe('formatReminderTime', () => {
  it('time only when today', () => {
    const today = new Date(2026, 6, 28, 18, 0);
    expect(formatReminderTime(iso(today), 'en')).toBe('6:00\u202fPM');
    expect(formatReminderTime(iso(today), 'pt-BR')).toBe('18:00');
  });

  it('day + month + time within the year; year added otherwise', () => {
    const aug = new Date(2026, 7, 2, 8, 0);
    expect(formatReminderTime(iso(aug), 'en')).toBe('2 Aug, 8:00\u202fAM');
    expect(formatReminderTime(iso(aug), 'pt-BR')).toBe('2 ago, 08:00');
    const next = new Date(2027, 0, 1, 8, 0);
    expect(formatReminderTime(iso(next), 'en')).toBe('1 Jan 2027, 8:00\u202fAM');
    expect(formatReminderTime(iso(next), 'pt-BR')).toBe('1 jan 2027, 08:00');
  });

  it('says tomorrow as Keep’s chip does when given the word (REM-02)', () => {
    const tomorrow = new Date(2026, 6, 29, 8, 0);
    expect(formatReminderTime(iso(tomorrow), 'en', 'Tomorrow')).toBe('Tomorrow, 8:00\u202fAM');
    expect(formatReminderTime(iso(tomorrow), 'pt-BR', 'Amanhã')).toBe('Amanhã, 08:00');
    // Without the word, the date as before.
    expect(formatReminderTime(iso(tomorrow), 'en')).toBe('29 Jul, 8:00\u202fAM');
  });
});

describe('formatReminderDay', () => {
  const words = { yesterday: 'Yesterday', today: 'Today', tomorrow: 'Tomorrow' };
  const day = (at: string, lang = 'en') => formatReminderDay(at, 'UTC', lang, words);

  it('names the days around today and prints the date alone for the others', () => {
    expect(day('2026-07-27T09:00:00Z')).toBe('Yesterday');
    expect(day('2026-07-28T09:00:00Z')).toBe('Today');
    expect(day('2026-07-29T09:00:00Z')).toBe('Tomorrow');
    // Measured on keep.google.com on 2026-12-22: the chip says "Dec 29" and nothing else.
    expect(day('2026-12-29T09:00:00Z')).toBe('Dec 29');
    expect(day('2027-01-05T09:00:00Z')).toBe('Jan 5, 2027');
    expect(day('2026-12-29T09:00:00Z', 'pt-BR')).toBe('29 de dez.');
  });

  it('keeps the day of the reminder’s own time zone', () => {
    // 9:00 AM on the 30th in Auckland is still the 29th in UTC.
    expect(formatReminderDay('2026-12-29T20:00:00Z', 'Pacific/Auckland', 'en', words)).toBe(
      'Dec 30',
    );
    expect(reminderDay('2026-12-29T20:00:00Z', 'Pacific/Auckland')).toEqual(new Date(2026, 11, 30));
  });
});

describe('formatCreatedTooltip', () => {
  it('stamps creation the way Keep stamps edits', () => {
    const yesterday = new Date(2026, 6, 27, 19, 11);
    expect(formatCreatedTooltip(iso(yesterday), 'en')).toBe('Created yesterday, 7:11\u202fPM');
    expect(formatCreatedTooltip(iso(yesterday), 'pt-BR')).toBe('Criação: ontem, 19:11');
    const march = new Date(2026, 2, 14, 10, 0);
    expect(formatCreatedTooltip(iso(march), 'pt-BR')).toBe('Criação: 14 mar');
  });
});

describe('formatHistoryStamp', () => {
  it("stamps versions the way Keep's history does, absolute even for yesterday", () => {
    const yesterday = new Date(2026, 6, 27, 20, 14);
    expect(formatHistoryStamp(iso(yesterday), 'pt-BR')).toBe('27 de jul., 20:14');
    expect(formatHistoryStamp(iso(yesterday), 'en')).toBe('Jul 27, 8:14\u202fPM');
    expect(formatHistoryStamp(iso(new Date(2025, 11, 18, 9, 5)), 'pt-BR')).toBe(
      '18 de dez. de 2025, 09:05',
    );
  });
});
