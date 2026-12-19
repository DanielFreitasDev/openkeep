import { useCallback } from 'react';

/**
 * Keep centres its dialogs on their own width and lands them on a half pixel
 * (left = round((page − width) × 2) / 2). This callback ref does the same to
 * a popup that CSS already centres, so its text rasterizes exactly as
 * Keep's does. It snaps again whenever the popup or the window resizes.
 */
export function useHalfPixelSnap() {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const snap = () => {
      el.style.translate = '';
      const x = el.getBoundingClientRect().x;
      el.style.translate = `${Math.round(x * 2) / 2 - x}px 0`;
    };
    snap();
    const observer = new ResizeObserver(snap);
    observer.observe(el);
    window.addEventListener('resize', snap);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', snap);
    };
  }, []);
}
