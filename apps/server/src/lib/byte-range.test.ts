import { describe, expect, it } from 'vitest';
import { requestedRange } from './byte-range.js';

describe('requestedRange', () => {
  it.each([
    ['bytes=0-', { start: 0, end: 99 }],
    ['bytes=0-1', { start: 0, end: 1 }],
    ['bytes=40-59', { start: 40, end: 59 }],
    ['bytes=40-500', { start: 40, end: 99 }],
    ['bytes=99-', { start: 99, end: 99 }],
    ['bytes=-10', { start: 90, end: 99 }],
    ['bytes=-500', { start: 0, end: 99 }],
  ])('%s is a part of a hundred bytes', (header, part) => {
    expect(requestedRange(header, 100)).toEqual(part);
  });

  it.each(['bytes=100-', 'bytes=100-200', 'bytes=-0'])('%s has nothing there', (header) => {
    expect(requestedRange(header, 100)).toBe('none');
  });

  it.each([undefined, '', 'bytes=', 'bytes=-', 'bytes=9-3', 'bytes=0-1,5-6', 'items=0-1', 'x'])(
    '%s gets the whole file',
    (header) => {
      expect(requestedRange(header, 100)).toBeNull();
    },
  );
});
