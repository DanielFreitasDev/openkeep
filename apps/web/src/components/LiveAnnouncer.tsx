import { useState } from 'react';
import { useAnnouncerStore } from '../stores/announcer.js';

/**
 * The page's polite live region (see stores/announcer.ts). A dialog hides the
 * page from assistive tech, so one that has something to say brings its own,
 * which starts empty.
 */
export function LiveAnnouncer({ inDialog = false }: { inDialog?: boolean }) {
  const current = useAnnouncerStore((s) => s.current);
  const [before] = useState(inDialog ? current?.id : undefined);
  return (
    <div
      aria-live="polite"
      className="sr-only"
      data-testid={inDialog ? 'dialog-announcer' : 'live-announcer'}
    >
      {current && current.id !== before && <span key={current.id}>{current.text}</span>}
    </div>
  );
}
