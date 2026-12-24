/**
 * Whether part of a scroller's content is still below its lower edge: told at
 * once, then every time it scrolls or either of them changes size. Keep casts
 * a shadow from a note's toolbar for as long as there is (MATRIX OPEN-02).
 * Returns the way to stop.
 */
export function watchMoreBelow(
  scroller: HTMLElement,
  onChange: (more: boolean) => void,
): () => void {
  const check = () => {
    // A pixel of tolerance: positions are fractional on scaled screens.
    onChange(scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1);
  };
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
  ro?.observe(scroller);
  if (scroller.firstElementChild) ro?.observe(scroller.firstElementChild);
  scroller.addEventListener('scroll', check, { passive: true });
  check();
  return () => {
    ro?.disconnect();
    scroller.removeEventListener('scroll', check);
  };
}

/** The shadow itself, for the toolbar under the scroller. */
export const moreBelowShadow = (more: boolean) =>
  `transition-shadow duration-[218ms] ease-in-out ${
    more ? 'shadow-[0_-2px_5px_0_rgba(0,0,0,0.2)]' : ''
  }`;
