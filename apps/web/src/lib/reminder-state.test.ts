import type { Reminder } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import { completed, passesAt } from './reminder-state.js';

const now = new Date('2026-12-23T12:00:00.000Z');
const reminder = (more: Partial<Reminder> = {}): Reminder => ({
  remindAt: '2026-12-23T09:00:00.000Z',
  allDay: false,
  rrule: null,
  timezone: 'UTC',
  snoozedUntil: null,
  rangAt: null,
  done: false,
  completedAt: null,
  ...more,
});

describe('when a reminder has gone by', () => {
  it('is its moment, the one that rang before the next one', () => {
    const daily = reminder({
      remindAt: '2026-12-24T09:00:00.000Z',
      rrule: 'FREQ=DAILY',
      rangAt: '2026-12-23T09:00:00.000Z',
    });
    expect(passesAt(daily)).toBe(Date.parse('2026-12-23T09:00:00.000Z'));
    expect(passesAt({ ...daily, rangAt: null })).toBe(Date.parse('2026-12-24T09:00:00.000Z'));
  });

  it('is the start of the day for a whole one, unless it was put off to an hour', () => {
    const allDay = reminder({ allDay: true });
    expect(passesAt(allDay)).toBe(new Date(2026, 11, 23).getTime());
    const later = '2026-12-23T15:00:00.000Z';
    expect(passesAt({ ...allDay, snoozedUntil: later })).toBe(Date.parse(later));
  });
});

describe('marking a reminder as complete', () => {
  it('ends one that does not repeat, or whose rule ran out', () => {
    expect(completed(reminder(), now)).toMatchObject({
      done: true,
      completedAt: now.toISOString(),
    });
    expect(completed(reminder({ rrule: 'FREQ=DAILY;COUNT=1', done: true }), now)).toMatchObject({
      completedAt: now.toISOString(),
    });
  });

  it('takes a repeating one to the next time, once that is known', () => {
    const next = '2026-12-24T09:00:00.000Z';
    const rang = reminder({
      remindAt: next,
      rrule: 'FREQ=DAILY',
      rangAt: '2026-12-23T09:00:00.000Z',
    });
    expect(completed(rang, now)).toMatchObject({ remindAt: next, rangAt: null, done: false });
    // It fell due a moment ago and the server has not moved it on yet.
    expect(completed(reminder({ rrule: 'FREQ=DAILY' }), now)).toBeNull();
  });
});
