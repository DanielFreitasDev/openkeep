import { reminderMoment, type SetReminder } from '@openkeep/shared';
import type { TFunction } from 'i18next';
import { reminderDay } from './dates.js';
import {
  newRepeat,
  type Repeat,
  type RepeatUnit,
  repeatOf,
  repeatSentence,
  ruleOf,
} from './reminder-rule.js';
import type { ReminderDraft } from './reminder-state.js';
import {
  at,
  type DayTimes,
  freshMoment,
  parseDay,
  parseTime,
  startOfDay,
  timeOf,
} from './reminder-time.js';

/**
 * What Keep's "Pick date & time" is filled with, how each field changes it and
 * when it refuses it (MATRIX REM-05), apart from how it is drawn.
 */

/** When the reminder of a whole day rings, as Google Tasks does. */
const ALL_DAY_TIME = '09:00';

export type RepeatChoice = 'none' | RepeatUnit | 'custom';

export interface ReminderForm {
  day: Date;
  /** `HH:MM`, or null when there is none. */
  time: string | null;
  /** "All day" was picked: the time cannot be typed in. */
  allDay: boolean;
  repeat: RepeatChoice;
  /** What the "Repeat" view is set to; it only counts while `repeat` is `custom`. */
  custom: Repeat;
  /** A stored rule there are no words for here: it stays as it is until another is picked. */
  kept: string | null;
  /** What was typed for a time and is none: it stays in the field until it is put right. */
  notATime: string | null;
  wrongDay: boolean;
  wrongTime: boolean;
}

/** Keep's rules of what cannot be saved: a time gone by, a day gone by, a year past 2999. */
function checked(form: ReminderForm, now: Date): ReminderForm {
  const gone =
    form.time === null ? form.day < startOfDay(now) : at(form.day, form.time).getTime() < +now;
  return {
    ...form,
    wrongDay: form.day.getFullYear() > 2999,
    wrongTime: gone || form.notATime !== null,
  };
}

/** The form for a reminder, or for a new one. */
export function fillForm(reminder: ReminderDraft | null, now: Date, times: DayTimes): ReminderForm {
  const moment = reminder && reminderMoment(reminder);
  const allDay = Boolean(reminder?.allDay);
  const date = moment ? new Date(moment) : freshMoment(now, times);
  const day =
    moment && allDay && reminder ? reminderDay(moment, reminder.timezone) : startOfDay(date);
  const rule = reminder?.rrule || null;
  const custom = rule && repeatOf(rule, day);
  return checked(
    {
      day,
      time: allDay ? null : timeOf(date),
      allDay,
      repeat: rule ? 'custom' : 'none',
      custom: custom || newRepeat(now),
      kept: custom ? null : rule,
      notATime: null,
      wrongDay: false,
      wrongTime: false,
    },
    now,
  );
}

export const putDay = (form: ReminderForm, day: Date, now: Date) => checked({ ...form, day }, now);

/** What was typed for a day; anything that is not one is today, as on Keep. */
export const typeDay = (form: ReminderForm, text: string, now: Date, lang: string) =>
  putDay(form, parseDay(text, lang) ?? startOfDay(now), now);

export const putTime = (form: ReminderForm, time: string, now: Date) =>
  checked({ ...form, allDay: false, time, notATime: null }, now);

/** What was typed for a time; with nothing there the reminder is for the whole day. */
export function typeTime(form: ReminderForm, text: string, now: Date, lang: string): ReminderForm {
  const time = parseTime(text, lang);
  const notATime = time === null && text.trim() !== '' ? text : null;
  return checked({ ...form, time, notATime }, now);
}

export const putAllDay = (form: ReminderForm, now: Date) =>
  checked({ ...form, allDay: true, time: null, notATime: null }, now);

/** "Custom": the time is there to be typed over, after "All day" from an empty field. */
export const freeTime = (form: ReminderForm): ReminderForm =>
  form.allDay ? { ...form, allDay: false, wrongTime: false } : form;

export const putCustom = (form: ReminderForm, custom: Repeat): ReminderForm => ({
  ...form,
  repeat: 'custom',
  custom,
  kept: null,
});

const CHOICES = {
  none: 'recurNone',
  day: 'recurDaily',
  week: 'recurWeekly',
  month: 'recurMonthly',
  year: 'recurYearly',
  custom: 'recurCustom',
} as const;

export const REPEAT_CHOICES = Object.keys(CHOICES) as RepeatChoice[];

export const repeatChoiceName = (choice: RepeatChoice, t: TFunction<'reminders'>) =>
  t(CHOICES[choice]);

/** What the field says: the choice, or a custom one in words. */
export function repeatName(form: ReminderForm, t: TFunction<'reminders'>, lang: string): string {
  if (form.repeat !== 'custom' || form.kept) return repeatChoiceName(form.repeat, t);
  return repeatSentence(form.custom, form.day, t, lang);
}

const RULES = {
  none: null,
  day: 'FREQ=DAILY',
  week: 'FREQ=WEEKLY',
  month: 'FREQ=MONTHLY',
  year: 'FREQ=YEARLY',
} as const;

/** The reminder the form stands for, in this browser's time zone. */
export function toReminder(form: ReminderForm): SetReminder {
  return {
    remindAt: at(form.day, form.time ?? ALL_DAY_TIME).toISOString(),
    allDay: form.time === null,
    rrule:
      form.repeat === 'custom' ? (form.kept ?? ruleOf(form.custom, form.day)) : RULES[form.repeat],
    timezone: browserTimezone(),
  };
}

export const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
