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

  it('shows the day within the current year, in each language’s order', () => {
    const march = new Date(2026, 2, 14, 10, 0);
    expect(formatEdited(iso(march), 'en')).toBe('Mar 14');
    expect(formatEdited(iso(march), 'pt-BR')).toBe('14 de mar.');
    expect(formatEdited(iso(march), 'es')).toBe('14 mar');
  });

  it('adds the year for older dates', () => {
    const old = new Date(2024, 11, 25, 10, 0);
    expect(formatEdited(iso(old), 'en')).toBe('Dec 25, 2024');
    expect(formatEdited(iso(old), 'pt-BR')).toBe('25 de dez. de 2024');
    expect(formatEdited(iso(old), 'es')).toBe('25 dic 2024');
  });
});

const EN = { yesterday: 'Yesterday', today: 'Today', tomorrow: 'Tomorrow' };
const PT = { yesterday: 'Ontem', today: 'Hoje', tomorrow: 'Amanhã' };

describe('formatReminderTime (Keep’s chip, REM-02)', () => {
  it('names the days around today', () => {
    const today = iso(new Date(2026, 6, 28, 18, 0));
    expect(formatReminderTime(today, 'en', EN)).toBe('Today, 6:00\u202fPM');
    expect(formatReminderTime(today, 'pt-BR', PT)).toBe('Hoje, 18:00');
    const yesterday = iso(new Date(2026, 6, 27, 8, 0));
    expect(formatReminderTime(yesterday, 'en', EN)).toBe('Yesterday, 8:00\u202fAM');
    expect(formatReminderTime(yesterday, 'pt-BR', PT)).toBe('Ontem, 08:00');
    const tomorrow = iso(new Date(2026, 6, 29, 8, 0));
    expect(formatReminderTime(tomorrow, 'en', EN)).toBe('Tomorrow, 8:00\u202fAM');
    expect(formatReminderTime(tomorrow, 'pt-BR', PT)).toBe('Amanhã, 08:00');
  });

  it('dates any other day, with the year once it is not this one', () => {
    const aug = iso(new Date(2026, 7, 2, 8, 0));
    expect(formatReminderTime(aug, 'en', EN)).toBe('Aug 2, 8:00\u202fAM');
    expect(formatReminderTime(aug, 'pt-BR', PT)).toBe('2 de ago., 08:00');
    const next = iso(new Date(2027, 0, 1, 8, 0));
    expect(formatReminderTime(next, 'en', EN)).toBe('Jan 1, 2027, 8:00\u202fAM');
    expect(formatReminderTime(next, 'pt-BR', PT)).toBe('1 de jan. de 2027, 08:00');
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
    expect(formatCreatedTooltip(iso(march), 'pt-BR')).toBe('Criação: 14 de mar.');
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
