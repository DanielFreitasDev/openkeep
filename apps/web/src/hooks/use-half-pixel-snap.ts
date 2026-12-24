import { type RefObject, useCallback } from 'react';

/**
 * Keep centres its dialogs on their own width and lands them on a half pixel
 * (left = round((page − width) × 2) / 2). This callback ref does the same to
 * a popup that CSS already centres, so its text rasterizes exactly as
 * Keep's does. It snaps again whenever the popup or the window resizes, and
 * leaves the popup in `popupRef`.
 */
export function useHalfPixelSnap(popupRef: RefObject<HTMLElement | null>) {
  return useCallback(
    (el: HTMLElement | null) => {
      popupRef.current = el;
      if (!el) return;
      const snap = () => {
        // Not a transform: under one, Chrome drops the box's own fraction of a
        // pixel and the letters land elsewhere.
        el.style.marginLeft = '';
        const x = el.getBoundingClientRect().x;
        el.style.marginLeft = `${Math.round(x * 2) / 2}px`;
      };
      snap();
      const observer = new ResizeObserver(snap);
      observer.observe(el);
      window.addEventListener('resize', snap);
      return () => {
        popupRef.current = null;
        observer.disconnect();
        window.removeEventListener('resize', snap);
      };
    },
    [popupRef],
  );
}
