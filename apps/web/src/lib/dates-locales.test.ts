// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectLanguage } from '../i18n/index.js';
import { findLocale, LOCALES, localeFor } from '../i18n/locales.js';
import { formatBytes } from './bytes.js';
import {
  formatCreatedTooltip,
  formatEdited,
  formatHistoryStamp,
  formatReminderTime,
  formatSearchDay,
  formatVersionStamp,
} from './dates.js';

/** Frozen clock: Tue 2026-07-28 15:00 local. */
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 6, 28, 15, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const iso = (d: Date) => d.toISOString();
const today = iso(new Date(2026, 6, 28, 9, 5));
const yesterday = iso(new Date(2026, 6, 27, 19, 11));
const thisYear = iso(new Date(2026, 2, 14, 10, 0));
const earlier = iso(new Date(2024, 11, 25, 8, 0));

/** A reminder on none of the days with a word of their own. */
const NO_WORDS = { yesterday: '', today: '', tomorrow: '' };

/** Expected output of every date helper, per registered locale. */
const EXPECTED: Record<string, Record<string, string>> = {
  en: {
    edited_today: '9:05\u202fAM',
    edited_yesterday: 'yesterday, 7:11\u202fPM',
    edited_thisYear: 'Mar 14',
    edited_earlier: 'Dec 25, 2024',
    reminder_thisYear: 'Mar 14, 10:00\u202fAM',
    created: 'Created yesterday, 7:11\u202fPM',
    history: 'Mar 14, 10:00\u202fAM',
    historyOld: 'Dec 25, 2024, 8:00\u202fAM',
    searchDay: 'Mar 14, 2026',
    bytes: '1.5 MB',
  },
  'pt-BR': {
    edited_today: '09:05',
    edited_yesterday: 'ontem, 19:11',
    edited_thisYear: '14 de mar.',
    edited_earlier: '25 de dez. de 2024',
    reminder_thisYear: '14 de mar., 10:00',
    created: 'Criação: ontem, 19:11',
    history: '14 de mar., 10:00',
    historyOld: '25 de dez. de 2024, 08:00',
    searchDay: '14 mar 2026',
    bytes: '1,5 MB',
  },
  es: {
    edited_today: '9:05',
    edited_yesterday: 'ayer, 19:11',
    edited_thisYear: '14 mar',
    edited_earlier: '25 dic 2024',
    reminder_thisYear: '14 mar, 10:00',
    created: 'Fecha de creación: ayer, 19:11',
    history: '14 mar, 10:00',
    historyOld: '25 dic 2024, 8:00',
    searchDay: '14 mar 2026',
    bytes: '1,5 MB',
  },
};

describe('date and number formats per locale', () => {
  it('covers every registered locale', () => {
    for (const { code } of LOCALES) expect(EXPECTED[code], code).toBeDefined();
  });

  describe.each(LOCALES.map((l) => l.code))('%s', (code) => {
    const want = EXPECTED[code] as Record<string, string>;

    it('stamps edits, reminders and creation', () => {
      expect(formatEdited(today, code)).toBe(want.edited_today);
      expect(formatEdited(yesterday, code)).toBe(want.edited_yesterday);
      expect(formatEdited(thisYear, code)).toBe(want.edited_thisYear);
      expect(formatEdited(earlier, code)).toBe(want.edited_earlier);
      expect(formatReminderTime(thisYear, code, NO_WORDS)).toBe(want.reminder_thisYear);
      expect(formatCreatedTooltip(yesterday, code)).toBe(want.created);
    });

    it('stamps version history and search days', () => {
      expect(formatHistoryStamp(thisYear, code)).toBe(want.history);
      expect(formatHistoryStamp(earlier, code)).toBe(want.historyOld);
      expect(formatSearchDay('2026-03-14', code)).toBe(want.searchDay);
      expect(formatVersionStamp(thisYear, code)).toContain('2026');
    });

    it('formats sizes with the locale decimal separator', () => {
      expect(formatBytes(1024 * 1024 * 1.5, code)).toBe(want.bytes);
    });

    it('formats weekday and long dates through Intl in the same language', () => {
      const d = new Date(2026, 6, 28, 15, 0, 0);
      const weekday = new Intl.DateTimeFormat(code, { weekday: 'long' }).format(d);
      expect(weekday).toBe({ en: 'Tuesday', 'pt-BR': 'terça-feira', es: 'martes' }[code]);
    });
  });
});

describe('locale lookup and detection', () => {
  it('maps regional tags to the registered language', () => {
    expect(findLocale('es-MX')?.code).toBe('es');
    expect(findLocale('es-ES')?.code).toBe('es');
    expect(findLocale('ES')?.code).toBe('es');
    expect(findLocale('pt-PT')?.code).toBe('pt-BR');
    expect(findLocale('pt_br')?.code).toBe('pt-BR');
    expect(findLocale('en-GB')?.code).toBe('en');
    expect(findLocale('fr')).toBeUndefined();
    expect(localeFor('fr').code).toBe('en');
    expect(localeFor(undefined).code).toBe('en');
  });

  it('detects the first preferred browser language that has a translation', () => {
    vi.stubGlobal('navigator', { languages: ['es-MX', 'en-US'], language: 'es-MX' });
    expect(detectLanguage()).toBe('es');
    vi.stubGlobal('navigator', { languages: ['fr-FR', 'pt-BR', 'es'], language: 'fr-FR' });
    expect(detectLanguage()).toBe('pt-BR');
    vi.stubGlobal('navigator', { languages: ['fr-FR', 'de'], language: 'fr-FR' });
    expect(detectLanguage()).toBe('en');
    vi.stubGlobal('navigator', { languages: [], language: 'es-AR' });
    expect(detectLanguage()).toBe('es');
  });
});
