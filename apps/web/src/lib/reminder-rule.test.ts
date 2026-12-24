import type { TFunction } from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n, { initI18n } from '../i18n/index.js';
import {
  isLastOfMonth,
  newRepeat,
  type Repeat,
  repeatOf,
  repeatSentence,
  ruleOf,
  ruleSentence,
  weekOfMonth,
} from './reminder-rule.js';

// Thursday, 24 December 2026: the fourth Thursday of its month, not the last.
const DAY = new Date(2026, 11, 24);
const NOW = new Date(2026, 11, 23, 5, 30);

let t: TFunction<'reminders'>;
const say = (lang: string) =>
  i18n.getFixedT(lang, 'reminders') as unknown as TFunction<'reminders'>;

beforeAll(async () => {
  await initI18n('en');
  t = say('en');
});

const repeat = (changes: Partial<Repeat>): Repeat => ({ ...newRepeat(NOW), ...changes });

describe('the rule the repeat view stands for', () => {
  it.each<[string, Partial<Repeat>]>([
    ['FREQ=DAILY', {}],
    ['FREQ=DAILY;INTERVAL=3', { every: 3 }],
    ['FREQ=WEEKLY;BYDAY=MO,TH', { unit: 'week', days: [0, 3] }],
    ['FREQ=MONTHLY', { unit: 'month' }],
    ['FREQ=MONTHLY;INTERVAL=2;BYDAY=4TH', { unit: 'month', every: 2, month: 'weekday' }],
    ['FREQ=MONTHLY;BYMONTHDAY=-1', { unit: 'month', month: 'last' }],
    ['FREQ=YEARLY;COUNT=5', { unit: 'year', ends: 'after', count: 5 }],
  ])('%s, there and back', (rule, changes) => {
    expect(ruleOf(repeat(changes), DAY)).toBe(rule);
    expect(repeatOf(rule, DAY)).toMatchObject(changes);
  });

  it('is on the day it starts on while no weekday is picked', () => {
    expect(ruleOf(repeat({ unit: 'week' }), DAY)).toBe('FREQ=WEEKLY;BYDAY=TH');
  });

  it('writes the last week of the month as the last, whatever its number', () => {
    const last = new Date(2026, 11, 31);
    expect(ruleOf(repeat({ unit: 'month', month: 'weekday' }), last)).toBe(
      'FREQ=MONTHLY;BYDAY=-1TH',
    );
    expect(weekOfMonth(DAY)).toBe(4);
    expect(weekOfMonth(new Date(2026, 1, 28))).toBe(-1);
    expect(isLastOfMonth(last)).toBe(true);
    expect(isLastOfMonth(DAY)).toBe(false);
  });

  it('ends with the end of the last day here, written as an instant', () => {
    const until = new Date(2027, 11, 23);
    const rule = ruleOf(repeat({ ends: 'on', until }), DAY);
    const stamp = /UNTIL=(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(rule);
    const [y, mo, d, h, mi, s] = (stamp ?? []).slice(1).map(Number) as number[];
    expect(new Date(Date.UTC(y!, mo! - 1, d, h, mi, s))).toEqual(
      new Date(2027, 11, 23, 23, 59, 59),
    );
    expect(repeatOf(rule, DAY)).toMatchObject({ ends: 'on', until });
  });

  it('starts from every day, and from ends worth having', () => {
    expect(newRepeat(NOW)).toEqual({
      every: 1,
      unit: 'day',
      days: [],
      month: 'same',
      ends: 'never',
      count: 2,
      until: new Date(2027, 11, 23),
    });
  });

  it.each([
    'FREQ=HOURLY',
    'FREQ=DAILY;BYHOUR=9',
    'FREQ=WEEKLY;BYDAY=1MO',
    'FREQ=MONTHLY;BYMONTHDAY=3',
    'FREQ=MONTHLY;BYDAY=5TH',
    'FREQ=YEARLY;BYDAY=MO',
    'nonsense',
  ])('has no way to show %s', (rule) => {
    expect(repeatOf(rule, DAY)).toBeNull();
    expect(ruleSentence(rule, DAY, t, 'en')).toBeNull();
  });
});

describe('the rule in words', () => {
  it.each([
    ['FREQ=DAILY', 'Repeats daily'],
    ['FREQ=DAILY;INTERVAL=2;COUNT=5', 'Repeats every 2 days. Occurs 5 times'],
    ['FREQ=WEEKLY', 'Repeats weekly on Thursday'],
    ['FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,MO', 'Repeats every 2 weeks on Monday and Thursday'],
    ['FREQ=WEEKLY;BYDAY=MO,TU,WE', 'Repeats weekly on Monday, Tuesday, and Wednesday'],
    ['FREQ=MONTHLY', 'Repeats monthly on the same day each month'],
    ['FREQ=MONTHLY;BYDAY=4TH', 'Repeats monthly on the fourth Thursday of the month'],
    [
      'FREQ=MONTHLY;INTERVAL=3;BYDAY=-1FR',
      'Repeats every 3 months on the last Friday of the month',
    ],
    ['FREQ=MONTHLY;BYMONTHDAY=-1', 'Repeats monthly on the last day of the month'],
    ['FREQ=YEARLY;UNTIL=20301224', 'Repeats yearly. Occurs until Dec 24, 2030'],
  ])('%s: %s', (rule, words) => {
    expect(ruleSentence(rule, DAY, t, 'en')).toBe(words);
  });

  it('says what the view is set to, a week without a day too', () => {
    expect(repeatSentence(repeat({ unit: 'week' }), DAY, t, 'en')).toBe('Repeats weekly');
    expect(repeatSentence(repeat({ unit: 'week', every: 2 }), DAY, t, 'en')).toBe(
      'Repeats every 2 weeks',
    );
  });

  // Read on Keep's own page in Portuguese, 2026-12-23.
  it('is Keep’s sentence in the other languages', () => {
    const rule = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;UNTIL=20271223';
    expect(ruleSentence(rule, DAY, say('pt-BR'), 'pt-BR')).toBe(
      'Repete a cada 2 semanas aos/às segunda-feira. Ocorre até 23 de dez. de 2027',
    );
    expect(ruleSentence('FREQ=MONTHLY;BYDAY=4TH', DAY, say('es'), 'es')).toBe(
      'Se repite todos los meses el cuarto jueves del mes',
    );
  });
});
