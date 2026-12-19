import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { readPhoneLayerHint } from '../lib/layout.js';
import { settingsQuery } from '../lib/queries.js';

/** Whether a media query matches, kept in step with the window. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const startupHint = typeof window === 'undefined' ? false : readPhoneLayerHint();

/**
 * The extras flag as the layout reads it: the setting once it has loaded, the
 * last session's value until then (the same one `<html data-mobile-layer>`
 * started from), so the first frames do not flash the other layout.
 */
export function useLayoutExtras(): boolean {
  const { data } = useQuery({ ...settingsQuery, select: (s) => s.openkeepExtras });
  return data ?? startupHint;
}

/**
 * Keep web below 600px: a 56px header, the drawer pinned to its rail (the menu
 * opens it over the page for a while) and one column as wide as the page.
 * The phone layer, an OpenKeep extra, replaces all of it.
 */
export function useKeepCompact(): boolean {
  const extras = useLayoutExtras();
  const narrow = useMediaQuery('(max-width: 599.98px)');
  return !extras && narrow;
}

/** The phone layout modeled on Keep's Android app: an OpenKeep extra, below 768px. */
export function usePhoneLayout(): boolean {
  const extras = useLayoutExtras();
  const narrow = useMediaQuery('(max-width: 767.98px)');
  return extras && narrow;
}
