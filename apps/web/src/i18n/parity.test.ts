import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resources } from './index.js';
import { DEFAULT_LOCALE, LOCALES } from './locales.js';

/**
 * Parity of every locale against English, the base. Adding a language means a
 * folder under `locales/` plus one entry in `LOCALES`; this file needs no edit.
 */

type Flat = Map<string, string>;

/** `namespace:path.to.key` → string, nested objects flattened. */
function flatten(locale: Record<string, Record<string, unknown>>): Flat {
  const out: Flat = new Map();
  const walk = (value: unknown, id: string) => {
    if (value !== null && typeof value === 'object') {
      for (const [k, v] of Object.entries(value))
        walk(v, id.includes(':') ? `${id}.${k}` : `${id}:${k}`);
    } else {
      out.set(id, String(value));
    }
  };
  for (const [ns, strings] of Object.entries(locale)) walk(strings, ns);
  return out;
}

const PLURAL = /^(.*)_(zero|one|two|few|many|other)$/;
const placeholders = (s: string) => new Set(s.match(/{{\s*[\w.]+\s*}}/g) ?? []);

/** Plural keys grouped by base; every other key kept as is. */
function split(flat: Flat) {
  const plain = new Map<string, string>();
  const plural = new Map<string, Map<string, string>>();
  for (const [id, value] of flat) {
    const m = id.match(PLURAL);
    if (m) {
      const forms = plural.get(m[1] as string) ?? new Map<string, string>();
      forms.set(m[2] as string, value);
      plural.set(m[1] as string, forms);
    } else {
      plain.set(id, value);
    }
  }
  return { plain, plural };
}

const en = split(flatten(resources[DEFAULT_LOCALE] as never));
const others = LOCALES.filter((l) => l.code !== DEFAULT_LOCALE);

describe('i18n locale registry', () => {
  it('registers every locale folder, and only those', () => {
    const dir = fileURLToPath(new URL('./locales/', import.meta.url));
    const folders = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    expect(folders).toEqual(LOCALES.map((l) => l.code).sort());
  });

  it('has the same namespace files in every folder', () => {
    const base = Object.keys(resources[DEFAULT_LOCALE] ?? {}).sort();
    expect(base.length).toBeGreaterThan(0);
    for (const { code } of LOCALES)
      expect(Object.keys(resources[code] ?? {}).sort(), code).toEqual(base);
  });

  it('uses codes Intl understands, with distinct names', () => {
    for (const { code } of LOCALES) {
      expect(Intl.getCanonicalLocales(code)[0], code).toBe(code);
    }
    expect(new Set(LOCALES.map((l) => l.nativeName)).size).toBe(LOCALES.length);
  });
});

describe.each(others.map((l) => l.code))('i18n parity: %s against en', (code) => {
  const flat = flatten(resources[code] as never);
  const mine = split(flat);
  const categories = new Set(new Intl.PluralRules(code).resolvedOptions().pluralCategories);

  it('has exactly the English keys, no missing and no extra', () => {
    expect([...mine.plain.keys()].sort()).toEqual([...en.plain.keys()].sort());
    expect([...mine.plural.keys()].sort()).toEqual([...en.plural.keys()].sort());
  });

  it('keeps the same interpolation placeholders', () => {
    for (const [id, value] of en.plain) {
      expect(placeholders(mine.plain.get(id) ?? ''), id).toEqual(placeholders(value));
    }
  });

  it("gives every plural key the forms its language's CLDR rules need", () => {
    for (const [base, forms] of mine.plural) {
      const names = [...forms.keys()];
      // Only categories this language has; `other` always; `one` whenever the language has it.
      for (const name of names) expect(categories.has(name as never), `${base}_${name}`).toBe(true);
      expect(names, base).toContain('other');
      if (categories.has('one')) expect(names, base).toContain('one');
      // `many` (es, pt: exact millions) is optional: i18next has no automatic fallback for it,
      // so the test below proves a lookup still resolves without it.
      for (const required of ['few', 'two', 'zero'] as const) {
        if (categories.has(required)) expect(names, base).toContain(required);
      }
    }
  });

  it('keeps count and the other placeholders in the plural forms', () => {
    for (const [base, forms] of mine.plural) {
      const english = placeholders(en.plural.get(base)?.get('other') ?? '');
      for (const [name, value] of forms) {
        for (const p of placeholders(value))
          expect(english.has(p), `${base}_${name}: ${p}`).toBe(true);
      }
      // `other` is the form every count falls back to: it must carry every placeholder.
      expect(placeholders(forms.get('other') ?? ''), `${base}_other`).toEqual(english);
    }
  });

  it('has no empty or whitespace-only value', () => {
    for (const [id, value] of flat)
      expect(value.trim(), `empty translation for ${id}`).not.toBe('');
  });
});

describe('i18n values of the base locale', () => {
  it('are never empty either', () => {
    for (const [id, value] of flatten(resources[DEFAULT_LOCALE] as never)) {
      expect(value.trim(), id).not.toBe('');
    }
  });
});
