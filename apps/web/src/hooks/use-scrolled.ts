import { useEffect, useState } from 'react';

/** Whether the page has left its top: Keep's header then trades its hairline for a raised shadow. */
export function useScrolled(): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () =>
      setScrolled(
        Math.max(window.scrollY, document.documentElement.scrollTop, document.body.scrollTop) > 0,
      );
    onScroll();
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', onScroll, { capture: true });
  }, []);
  return scrolled;
}

/** The line, or the shadow, under the header and under the bar that takes its place. */
export const headerEdgeClass = (scrolled: boolean) =>
  scrolled ? 'shadow-(--k-header-raised)' : 'shadow-[inset_0_-1px_0_0_var(--k-header-line)]';
