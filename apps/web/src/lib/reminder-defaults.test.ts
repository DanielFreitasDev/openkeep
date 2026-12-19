import { describe, expect, it } from 'vitest';
import { remindersPageDefault } from './reminder-defaults.js';

const at = (h: number, m: number) => new Date(2026, 11, 19, h, m);
const stamp = (d: Date) =>
  `${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

describe('remindersPageDefault (Keep)', () => {
  it('sets three hours past the current hour while that is 20:00 or earlier', () => {
    expect(stamp(remindersPageDefault(at(0, 11)))).toBe('19 03:00');
    expect(stamp(remindersPageDefault(at(1, 10)))).toBe('19 04:00');
    expect(stamp(remindersPageDefault(at(5, 10)))).toBe('19 08:00');
    expect(stamp(remindersPageDefault(at(13, 10)))).toBe('19 16:00');
    expect(stamp(remindersPageDefault(at(17, 10)))).toBe('19 20:00');
  });

  it('moves to tomorrow at 08:00 once that would pass 20:00', () => {
    expect(stamp(remindersPageDefault(at(18, 11)))).toBe('20 08:00');
    expect(stamp(remindersPageDefault(at(19, 11)))).toBe('20 08:00');
    expect(stamp(remindersPageDefault(at(20, 10)))).toBe('20 08:00');
    expect(stamp(remindersPageDefault(at(22, 30)))).toBe('20 08:00');
  });
});
