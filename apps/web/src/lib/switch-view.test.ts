// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { switchView } from './switch-view.js';

let said: string[];
const steps = {
  show: () => void said.push('show'),
  shown: () => void said.push('shown'),
  settled: () => void said.push('settled'),
};

describe('switchView', () => {
  let sheet: HTMLElement;
  /** What was animated: a view's opacity, or the sheet's height, and for how long. */
  let animated: { height?: string[]; opacity?: number[]; duration: number }[];
  beforeEach(() => {
    vi.useFakeTimers();
    said = [];
    animated = [];
    sheet = document.createElement('div');
    sheet.append(document.createElement('p'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  /** Without it, as in happy-dom, there is nothing to animate with. */
  const animate = () => {
    for (const el of [sheet, ...sheet.children]) {
      el.animate = ((frames: object, { duration }: { duration: number }) => {
        animated.push({ ...frames, duration });
        return { cancel: () => {} };
      }) as never;
    }
  };

  it('changes the view once the old one has faded out, then settles', () => {
    animate();
    switchView(sheet, steps);
    expect(animated).toEqual([{ opacity: [1, 0], duration: 100 }]);
    // Pressed again meanwhile, it does not start over.
    switchView(sheet, steps);
    vi.advanceTimersByTime(99);
    expect(said).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(said).toEqual(['show', 'shown']);
    expect(animated.slice(1)).toEqual([
      { height: ['0px', '0px'], duration: 100 },
      { opacity: [0, 1], duration: 100 },
    ]);
    vi.advanceTimersByTime(100);
    expect(said).toEqual(['show', 'shown', 'settled']);
    switchView(sheet, steps);
    vi.advanceTimersByTime(100);
    expect(said).toHaveLength(5);
  });

  it('keeps the height a sheet had for as long as its people take to come in', () => {
    animate();
    const height = vi.spyOn(sheet, 'offsetHeight', 'get').mockReturnValue(163);
    switchView(sheet, { ...steps, show: () => height.mockReturnValue(257), grows: false });
    vi.advanceTimersByTime(100);
    expect(animated[1]).toEqual({ height: ['163px', '163px'], duration: 200 });
  });

  it('changes it at once for who asked for less motion, or without a sheet', () => {
    animate();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    switchView(sheet, steps);
    expect(said).toEqual(['show', 'shown', 'settled']);
    switchView(null, { show: steps.show });
    expect(said).toHaveLength(4);
    expect(animated).toEqual([]);
  });
});
