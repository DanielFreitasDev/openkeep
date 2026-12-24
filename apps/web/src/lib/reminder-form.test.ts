import { createInstance, type TFunction } from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import { resources } from '../i18n/index.js';
import {
  fillForm,
  freeTime,
  putAllDay,
  putCustom,
  putDay,
  putTime,
  repeatName,
  toReminder,
  typeDay,
  typeTime,
} from './reminder-form.js';
import { newRepeat } from './reminder-rule.js';
import type { ReminderDraft } from './reminder-state.js';

// Wednesday, December 23, 2026, ten past nine in the morning, here.
const now = new Date(2026, 11, 23, 9, 10);
const times = { morning: '08:00', afternoon: '13:00', evening: '18:00' };
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const draft = (when: Date, more: Partial<ReminderDraft> = {}): ReminderDraft => ({
  remindAt: when.toISOString(),
  timezone,
  ...more,
});

let t: TFunction<'reminders'>;
beforeAll(async () => {
  const i18n = createInstance();
  await i18n.init({
    lng: 'en',
    resources,
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
  t = i18n.getFixedT('en', 'reminders');
});

describe('what the form starts from', () => {
  it('starts a new reminder three hours from now', () => {
    const form = fillForm(null, now, times);
    expect(form).toMatchObject({ time: '12:00', allDay: false, repeat: 'none', wrongTime: false });
    expect(toReminder(form)).toEqual({
      remindAt: new Date(2026, 11, 23, 12, 0).toISOString(),
      allDay: false,
      rrule: null,
      timezone,
    });
  });

  it('shows a repeating one in words, and saves the same rule', () => {
    const form = fillForm(
      draft(new Date(2026, 11, 28, 10, 0), { rrule: 'FREQ=WEEKLY' }),
      now,
      times,
    );
    expect(form.repeat).toBe('custom');
    expect(repeatName(form, t, 'en')).toBe('Repeats weekly on Monday');
    expect(toReminder(form).rrule).toBe('FREQ=WEEKLY;BYDAY=MO');
  });

  it('keeps a rule it has no words for until another is picked', () => {
    const rule = 'FREQ=YEARLY;BYMONTH=1,7;BYMONTHDAY=1';
    const form = fillForm(draft(new Date(2027, 0, 1, 8, 0), { rrule: rule }), now, times);
    expect(repeatName(form, t, 'en')).toBe('Custom');
    expect(toReminder(putTime(form, '09:30', now)).rrule).toBe(rule);
    expect(toReminder({ ...form, repeat: 'none' }).rrule).toBeNull();
    expect(toReminder(putCustom(form, newRepeat(now))).rrule).toBe('FREQ=DAILY');
  });

  it('refuses the time a repeating one rang at, which is what it shows', () => {
    const form = fillForm(
      draft(new Date(2026, 11, 24, 8, 0), {
        rrule: 'FREQ=DAILY',
        rangAt: new Date(2026, 11, 23, 8, 0).toISOString(),
      }),
      now,
      times,
    );
    expect(form).toMatchObject({ day: new Date(2026, 11, 23), time: '08:00', wrongTime: true });
  });

  it('opens a whole day as one, today’s included', () => {
    const form = fillForm(draft(new Date(2026, 11, 23, 9, 0), { allDay: true }), now, times);
    expect(form).toMatchObject({ allDay: true, time: null, wrongTime: false });
    expect(toReminder(form)).toMatchObject({ allDay: true, rrule: null });
  });
});

describe('what cannot be saved', () => {
  const fresh = () => fillForm(null, now, times);

  it('refuses a time gone by until the day or the time changes', () => {
    const past = typeTime(fresh(), '8', now, 'en');
    expect(past).toMatchObject({ time: '08:00', wrongTime: true });
    expect(putDay(past, new Date(2026, 11, 24), now).wrongTime).toBe(false);
    expect(putTime(past, '20:00', now).wrongTime).toBe(false);
  });

  it('keeps what is not a time in the field, whatever the day', () => {
    const wrong = typeTime(fresh(), 'abc', now, 'en');
    expect(wrong).toMatchObject({ time: null, notATime: 'abc', wrongTime: true });
    expect(putDay(wrong, new Date(2026, 11, 24), now).wrongTime).toBe(true);
    expect(putAllDay(wrong, now)).toMatchObject({ notATime: null, wrongTime: false });
  });

  it('takes an empty time for the whole day', () => {
    const form = typeTime(fresh(), ' ', now, 'en');
    expect(form).toMatchObject({ time: null, notATime: null, wrongTime: false });
    expect(toReminder(form)).toMatchObject({
      remindAt: new Date(2026, 11, 23, 9, 0).toISOString(),
      allDay: true,
    });
    expect(putDay(form, new Date(2026, 11, 22), now).wrongTime).toBe(true);
  });

  it('takes what is not a day for today, and refuses a year past 2999', () => {
    const later = putDay(fresh(), new Date(2027, 0, 5), now);
    expect(typeDay(later, 'xyz', now, 'en').day).toEqual(new Date(2026, 11, 23));
    expect(typeDay(later, 'Jan 1, 3001', now, 'en').wrongDay).toBe(true);
  });

  it('empties the field for "Custom" after a whole day, and leaves a time as it is', () => {
    expect(freeTime(putAllDay(fresh(), now))).toMatchObject({ allDay: false, time: null });
    expect(freeTime(fresh()).time).toBe('12:00');
  });
});
