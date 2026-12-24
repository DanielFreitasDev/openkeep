import { createInstance, type TFunction } from 'i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import catalog from '../../../../docs/parity/keep-strings/catalog.json';
import en from '../../../../docs/parity/keep-strings/en.json';
import es from '../../../../docs/parity/keep-strings/es.json';
import ptBR from '../../../../docs/parity/keep-strings/pt-BR.json';
import { escapeVisible, firstDifference } from '../../../../scripts/parity/text-compare.mjs';
import { KEEP_SHORTCUT_ROWS } from '../components/shell/keep-shortcuts.js';
import {
  formatClockTime,
  formatCreatedTooltip,
  formatEdited,
  formatHistoryStamp,
  formatReminderTime,
  formatWeekdayTime,
} from '../lib/dates.js';
import { resources } from './index.js';

/**
 * Literal text parity with keep.google.com (docs/parity/keep-strings/). Every
 * string Keep showed in a captured state is compared, code unit by code unit,
 * with what OpenKeep renders it from: no trim, no Unicode normalization, no
 * case folding, so "…" is not "...", a no-break space is not a space and an
 * en dash is not a hyphen. Dates and times are compared apart, with the clock
 * and the time zone frozen. The rendered accessible names are checked in the
 * browser by e2e/tests/keep-strings.spec.ts.
 */

// The dynamic segments are local wall times; pin the zone they are read in.
process.env.TZ = 'America/Sao_Paulo';

type Lang = 'en' | 'pt-BR' | 'es';
interface Reference {
  language: string;
  strings: Record<string, string>;
  provenance?: Record<string, string>;
}
interface OpenKeepSource {
  key?: string;
  params?: Record<string, string | number>;
  render?: string;
  shortcutRow?: number;
  deviation?: string;
  why?: string;
  deviationIn?: Record<string, { deviation: string; why: string; value: string }>;
}
interface Entry {
  id: string;
  state: string;
  selector: string;
  channel: string;
  openkeep: OpenKeepSource;
}
interface Dynamic {
  id: string;
  state: string;
  selector: string;
  key?: string;
  param?: string;
  format: 'edited' | 'created' | 'clock' | 'weekdayTime' | 'reminderStamp' | 'history';
  /** Owned by another work package: recorded, not asserted here. */
  pending?: string;
  now: string;
  at: string;
}

const REFERENCES: Record<Lang, Reference> = { en, 'pt-BR': ptBR, es };
const LANGS = Object.keys(REFERENCES) as Lang[];
const ENTRIES = catalog.entries as Entry[];
const DYNAMIC = catalog.dynamic as Dynamic[];

/**
 * The literal comparison's verdict: `null` when equal, else a report with the
 * scenario, the semantic selector, the language, both strings, the index of
 * the first differing character and the code point on each side.
 */
function literalReport(c: {
  scenario: string;
  selector: string;
  language: string;
  expected: string;
  received: string;
}): string | null {
  const diff = firstDifference(c.expected, c.received);
  if (!diff) return null;
  const side = (s: typeof diff.expected) =>
    s ? `${s.codePoint}${s.name ? ` ${s.name}` : ''} ${JSON.stringify(s.char)}` : 'end of string';
  return [
    `scenario=${c.scenario} selector=${c.selector} language=${c.language}`,
    `  expected (Keep):     ${JSON.stringify(c.expected)}  ${escapeVisible(c.expected)}`,
    `  received (OpenKeep): ${JSON.stringify(c.received)}  ${escapeVisible(c.received)}`,
    `  first difference at UTF-16 index ${diff.utf16Index} (code point ${diff.codePointIndex}): expected ${side(diff.expected)}, received ${side(diff.received)}`,
  ].join('\n');
}

function translator(lang: Lang): TFunction {
  const i18n = createInstance();
  void i18n.init({
    resources,
    lng: lang,
    // A key the language lacks must not borrow English here: it is a difference.
    fallbackLng: false,
    initAsync: false,
    interpolation: { escapeValue: false },
    returnEmptyString: false,
  });
  return i18n.t;
}

/** What OpenKeep shows for an entry in a language. */
function rendered(source: OpenKeepSource, t: TFunction): string {
  if (source.shortcutRow !== undefined) {
    const row = KEEP_SHORTCUT_ROWS[source.shortcutRow];
    if (!row) throw new Error(`no shortcut row ${source.shortcutRow}`);
    return row.keys;
  }
  if (!source.key) throw new Error('entry has neither a key nor a deviation');
  const params = Object.fromEntries(
    Object.entries(source.params ?? {}).map(([k, v]) => [
      k,
      typeof v === 'string' && v.startsWith('@') ? t(v.slice(1)) : v,
    ]),
  );
  const value = t(source.key, params);
  return source.render ? source.render.replace('{value}', value) : value;
}

const STAMPS: Record<Dynamic['format'], (iso: string, lang: string) => string> = {
  edited: formatEdited,
  created: formatCreatedTooltip,
  clock: formatClockTime,
  weekdayTime: formatWeekdayTime,
  // The reminder chip names the days around today in the interface's words (REM-02).
  reminderStamp: (iso, lang) => {
    const t = translator(lang as Lang);
    return formatReminderTime(iso, lang, {
      yesterday: t('reminders:yesterday'),
      today: t('reminders:today'),
      tomorrow: t('reminders:tomorrow'),
    });
  },
  history: formatHistoryStamp,
};

describe('the literal comparison itself', () => {
  const base = { scenario: 'self-test', selector: 'role=textbox', language: 'pt-BR' };

  it('"Criar uma nota…" against "Criar uma nota..." fails at the ellipsis', () => {
    const report = literalReport({
      ...base,
      expected: 'Criar uma nota…',
      received: 'Criar uma nota...',
    });
    expect(report).toContain('UTF-16 index 14');
    expect(report).toContain('U+2026 HORIZONTAL ELLIPSIS');
    expect(report).toContain('U+002E FULL STOP');
  });

  it('a no-break space is not a space', () => {
    const report = literalReport({
      ...base,
      expected: 'Pulsar Mayús\u00a0+\u00a0j',
      received: 'Pulsar Mayús + j',
    });
    expect(report).toContain('UTF-16 index 12');
    expect(report).toContain('U+00A0 NO-BREAK SPACE');
    expect(report).toContain('U+0020 SPACE');
  });

  it('the narrow no-break space Keep puts before AM is not a space', () => {
    const report = literalReport({ ...base, expected: '10:06\u202fAM', received: '10:06 AM' });
    expect(report).toContain('U+202F NARROW NO-BREAK SPACE');
  });

  it('an en dash is not a hyphen, and nothing is trimmed or case-folded', () => {
    expect(literalReport({ ...base, expected: 'a – b', received: 'a - b' })).toContain(
      'U+2013 EN DASH',
    );
    expect(literalReport({ ...base, expected: 'Fixar', received: 'Fixar ' })).toContain(
      'expected end of string, received U+0020 SPACE',
    );
    expect(literalReport({ ...base, expected: 'list item', received: 'List item' })).toContain(
      'UTF-16 index 0',
    );
    expect(literalReport({ ...base, expected: 'Fixar', received: 'Fixar' })).toBeNull();
  });
});

describe('the reference is complete and consistent', () => {
  const ids = new Set([...ENTRIES.map((e) => e.id), ...DYNAMIC.map((d) => d.id)]);

  it('ids are unique and every string in a language file belongs to a catalog entry', () => {
    expect(ids.size).toBe(ENTRIES.length + DYNAMIC.length);
    for (const lang of LANGS) {
      const orphans = Object.keys(REFERENCES[lang].strings).filter((id) => !ids.has(id));
      expect(orphans, `${lang} strings with no catalog entry`).toEqual([]);
    }
  });

  it('every entry says where OpenKeep takes it from, or why it deviates', () => {
    for (const entry of ENTRIES) {
      const s = entry.openkeep;
      const ok = s.key !== undefined || s.shortcutRow !== undefined || (s.deviation && s.why);
      expect(ok, entry.id).toBeTruthy();
    }
  });
});

describe('static strings read as Keep reads them', () => {
  for (const lang of LANGS) {
    const t = translator(lang);
    const reference = REFERENCES[lang];
    for (const entry of ENTRIES) {
      const expected = reference.strings[entry.id];
      if (expected === undefined || entry.openkeep.deviation) continue;
      const declared = entry.openkeep.deviationIn?.[lang];
      it(`${lang} ${entry.id}`, () => {
        const received = rendered(entry.openkeep, t);
        // A declared deviation renders its own value — and must still differ from Keep's.
        const want = declared ? declared.value : expected;
        if (declared) expect(declared.value).not.toBe(expected);
        const report = literalReport({
          scenario: entry.state,
          selector: entry.selector,
          language: lang,
          expected: want,
          received,
        });
        if (report) expect.fail(report);
      });
    }
  }
});

describe('dates and times follow Keep (frozen clock, America/Sao_Paulo)', () => {
  afterEach(() => vi.useRealTimers());

  for (const lang of LANGS) {
    for (const d of DYNAMIC) {
      const expected = REFERENCES[lang].strings[d.id];
      if (expected === undefined || d.pending) continue;
      it(`${lang} ${d.id}`, () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(d.now));
        const iso = new Date(d.at).toISOString();
        const stamp = STAMPS[d.format](iso, lang);
        const received = d.key && d.param ? translator(lang)(d.key, { [d.param]: stamp }) : stamp;
        const report = literalReport({
          scenario: d.state,
          selector: d.selector,
          language: lang,
          expected,
          received,
        });
        if (report) expect.fail(report);
      });
    }
  }

  it('the zone is the one pinned, so "today" and "tomorrow" are local days', () => {
    expect(new Date('2026-12-19T23:30:00').getTimezoneOffset()).toBe(180);
  });
});
