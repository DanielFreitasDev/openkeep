import { useAnnouncerStore } from '../stores/announcer.js';

/** The page's polite live region (see stores/announcer.ts). */
export function LiveAnnouncer() {
  const current = useAnnouncerStore((s) => s.current);
  return (
    <div aria-live="polite" className="sr-only" data-testid="live-announcer">
      {current && <span key={current.id}>{current.text}</span>}
    </div>
  );
}
