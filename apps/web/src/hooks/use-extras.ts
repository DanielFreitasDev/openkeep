import { useQuery } from '@tanstack/react-query';
import { settingsQuery } from '../lib/queries.js';

/**
 * Whether OpenKeep's own features are on. They change Keep's menus, shortcuts
 * and flows, so the default experience is Keep's and these wait behind one
 * reversible switch in the account menu (`settings.openkeepExtras`).
 */
export function useExtras(): boolean {
  const { data } = useQuery({ ...settingsQuery, select: (s) => s.openkeepExtras });
  return data ?? false;
}
