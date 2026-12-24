import { flushSync } from 'react-dom';
import { prefersReducedMotion } from '../hooks/use-mount-transition.js';

const STEP = 100;
const leaving = new WeakSet<HTMLElement>();

/** Fades every view on a sheet, and gives back what takes the fading off again. */
function fade(sheet: HTMLElement, from: number, to: number, options: KeyframeAnimationOptions) {
  const fades = Array.from(sheet.children, (view) =>
    view.animate({ opacity: [from, to] }, { duration: STEP, easing: 'ease-in', ...options }),
  );
  return () => {
    for (const each of fades) each.cancel();
  };
}

/**
 * Changes what a note's sheet shows, the note or the people on it, as Keep
 * does: the old view fades out, the sheet takes the new one's height, the new
 * one fades in, a tenth of a second each (keep.google.com, 2026-12-23).
 * `show` is the state change that swaps the two; `shown` comes right after it,
 * `settled` once the sheet has its new height. An open note's sheet does not
 * grow ahead of its people: they fade in over it at the height it had.
 */
export function switchView(
  sheet: HTMLElement | null,
  {
    show,
    shown,
    settled,
    grows = true,
  }: { show: () => void; shown?: () => void; settled?: () => void; grows?: boolean },
): void {
  if (!sheet || typeof sheet.animate !== 'function' || prefersReducedMotion()) {
    flushSync(show);
    shown?.();
    settled?.();
    return;
  }
  // A second press while the old view is on its way out.
  if (leaving.has(sheet)) return;
  leaving.add(sheet);
  const before = sheet.offsetHeight;
  const takeOff = fade(sheet, 1, 0, { fill: 'forwards' });
  setTimeout(() => {
    leaving.delete(sheet);
    flushSync(show);
    takeOff();
    shown?.();
    const after = grows ? sheet.offsetHeight : before;
    sheet.animate(
      { height: [`${before}px`, `${after}px`] },
      { duration: grows ? STEP : 2 * STEP, easing: 'ease-in' },
    );
    fade(sheet, 0, 1, { delay: STEP, fill: 'backwards' });
    if (settled) setTimeout(settled, STEP);
  }, STEP);
}
