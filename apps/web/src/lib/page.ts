import { newId } from '@openkeep/shared';

/** This page, among the tabs and windows the app is open in. */
export const PAGE = newId();

const lockOf = (page: string) => `openkeep:page:${page}`;

// Held for as long as the page lives; the browser lets go of it whichever way
// the page ends. Over plain http there are no locks, and other pages go unseen.
const { locks } = navigator;
void locks?.request(lockOf(PAGE), () => new Promise(() => undefined)).catch(() => undefined);

/** Whether a page of the app is still there: this one, or one in another tab. */
export async function isPageOpen(page: string): Promise<boolean> {
  if (page === PAGE) return true;
  const { held = [] } = (await locks?.query().catch(() => undefined)) ?? {};
  return held.some(({ name }) => name === lockOf(page));
}
