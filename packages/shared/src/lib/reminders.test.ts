import { describe, expect, it } from 'vitest';
import { reminderMoment } from './reminders.js';

describe('the moment a reminder is about', () => {
  const next = '2026-12-24T08:00:00.000Z';

  it('is the next time it rings', () => {
    expect(reminderMoment({ remindAt: next })).toBe(next);
    expect(reminderMoment({ remindAt: next, snoozedUntil: null, rangAt: null })).toBe(next);
  });

  it('is the hour it was put off to', () => {
    const snoozedUntil = '2026-12-23T10:30:00.000Z';
    expect(reminderMoment({ remindAt: next, snoozedUntil })).toBe(snoozedUntil);
  });

  it('is the time that rang, as long as nobody is done with it', () => {
    const rangAt = '2026-12-23T08:00:00.000Z';
    expect(reminderMoment({ remindAt: next, snoozedUntil: null, rangAt })).toBe(rangAt);
  });
});
