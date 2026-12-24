import { createInstance } from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import { resources } from './index.js';
import { LOCALES } from './locales.js';

async function instance(lng: string) {
  const i18n = createInstance();
  await i18n.init({
    resources,
    lng,
    fallbackLng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    returnEmptyString: false,
    saveMissing: false,
  });
  return i18n;
}

/** [namespace:key, count, expected text] per language. */
const PLURALS: Record<string, [string, number, string][]> = {
  en: [
    ['editor:wordCount', 1, '1 word'],
    ['editor:wordCount', 0, '0 words'],
    ['editor:wordCount', 2, '2 words'],
    ['trash:banner', 1, 'Notes in Trash are deleted after 1 day.'],
    ['trash:banner', 30, 'Notes in Trash are deleted after 30 days.'],
  ],
  'pt-BR': [
    ['editor:wordCount', 1, '1 palavra'],
    // Portuguese reads zero as singular (CLDR: one is i = 0..1).
    ['editor:wordCount', 0, '0 palavra'],
    ['editor:wordCount', 2, '2 palavras'],
    ['trash:banner', 1, 'As notas na lixeira são excluídas após 1 dia.'],
    ['trash:banner', 30, 'As notas na lixeira são excluídas após 30 dias.'],
  ],
  es: [
    ['editor:wordCount', 1, '1 palabra'],
    // Spanish reads zero as plural.
    ['editor:wordCount', 0, '0 palabras'],
    ['editor:wordCount', 2, '2 palabras'],
    ['editor:wordCount', 1_000_000, '1000000 de palabras'],
    ['trash:banner', 1, 'Las notas de la papelera se eliminan después de 1 día.'],
    ['trash:banner', 30, 'Las notas de la papelera se eliminan después de 30 días.'],
    ['reminders:unitMonths', 1, 'mes'],
    ['reminders:unitMonths', 3, 'meses'],
  ],
};

/** [namespace:key, options, expected text] per language. */
const INTERPOLATION: Record<string, [string, Record<string, unknown>, string][]> = {
  en: [
    [
      'notes:storageFullOf',
      { quota: '1 GB' },
      'Your storage is full (1 GB). Delete attachments or empty the trash to free space.',
    ],
    ['editor:findCount', { current: 2, total: 5 }, '2/5'],
    ['labels:createNamed', { name: 'Work' }, 'Create "Work"'],
  ],
  'pt-BR': [
    ['editor:findCount', { current: 2, total: 5 }, '2/5'],
    ['labels:createNamed', { name: 'Trabalho' }, 'Criar "Trabalho"'],
  ],
  es: [
    [
      'notes:storageFullOf',
      { quota: '1 GB' },
      'Tu almacenamiento está lleno (1 GB). Elimina archivos adjuntos o vacía la papelera para liberar espacio.',
    ],
    ['editor:findCount', { current: 2, total: 5 }, '2/5'],
    ['labels:createNamed', { name: 'Trabajo' }, 'Crear "Trabajo"'],
    ['admin:deleteDone', { email: 'a@b.c', count: 3 }, 'a@b.c eliminada, con 3 notas.'],
    ['search:chip_before', { value: '3 mar 2026' }, 'Editada antes del 3 mar 2026'],
  ],
};

describe('plural forms and interpolation', () => {
  it('has a case list for every registered locale', () => {
    for (const { code } of LOCALES) {
      expect(PLURALS[code], `plural cases for ${code}`).toBeDefined();
      expect(INTERPOLATION[code], `interpolation cases for ${code}`).toBeDefined();
    }
  });

  describe.each(LOCALES.map((l) => l.code))('%s', (code) => {
    let i18n: Awaited<ReturnType<typeof instance>>;
    beforeAll(async () => {
      i18n = await instance(code);
    });

    it.each(PLURALS[code] ?? [])('%s with count %d reads "%s"', (id, count, expected) => {
      const [ns, key] = id.split(':') as [string, string];
      expect(i18n.t(key, { ns, count })).toBe(expected);
    });

    it.each(INTERPOLATION[code] ?? [])('%s fills its placeholders', (id, options, expected) => {
      const [ns, key] = id.split(':') as [string, string];
      expect(i18n.t(key, { ns, ...options })).toBe(expected);
    });

    it('never answers a plural lookup with the raw key, whatever the count', () => {
      for (const count of [0, 1, 2, 5, 21, 100, 1_000_000, 1.5]) {
        const out = i18n.t('wordCount', { ns: 'editor', count });
        expect(out, `count ${count}`).not.toContain('wordCount');
        expect(out, `count ${count}`).toContain(String(count));
      }
    });
  });
});
