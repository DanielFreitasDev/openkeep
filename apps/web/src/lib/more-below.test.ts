// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { watchMoreBelow } from './more-below.js';

it('tells whether part of the note is still under the edge, until it is stopped', () => {
  const scroller = document.createElement('div');
  const size = { clientHeight: 100, scrollHeight: 250 };
  for (const key of ['clientHeight', 'scrollHeight'] as const) {
    Object.defineProperty(scroller, key, { get: () => size[key] });
  }
  const more = vi.fn();
  const stop = watchMoreBelow(scroller, more);
  expect(more).toHaveBeenLastCalledWith(true);

  const scrollTo = (top: number) => {
    scroller.scrollTop = top;
    scroller.dispatchEvent(new Event('scroll'));
  };
  // Half a pixel short of the end is the end: positions are fractional.
  scrollTo(149.5);
  expect(more).toHaveBeenLastCalledWith(false);
  scrollTo(100);
  expect(more).toHaveBeenLastCalledWith(true);

  stop();
  more.mockClear();
  scrollTo(150);
  expect(more).not.toHaveBeenCalled();
});
