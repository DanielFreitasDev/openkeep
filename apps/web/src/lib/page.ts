import { newId } from '@openkeep/shared';

/** This page, among the tabs and windows the app is open in. */
export const PAGE = newId();

/** The pages this one speaks for: itself, and those it has taken over from. */
const mine = new Set([PAGE]);

/** Whether what was written there is for this page to send; with no name, whoever finds it does. */
export const speaksFor = (page: string | undefined) => page === undefined || mine.has(page);

const { locks } = navigator;

/**
 * Takes a page's lock for as long as this page lives: the browser lets go of
 * it whichever way the page ends. False when another has it.
 */
const hold = (page: string, options: LockOptions = {}) =>
  new Promise<boolean>((resolve) => {
    locks
      .request(`openkeep:page:${page}`, options, (lock) => {
        resolve(lock !== null);
        return lock ? new Promise(() => undefined) : undefined;
      })
      // None to be had here: then nobody has them.
      .catch(() => resolve(true));
  });
if (locks) void hold(PAGE);

// Over plain http there are no locks, and each answers for the pages it speaks for.
const calls =
  !locks && typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('openkeep:pages')
    : undefined;
calls?.addEventListener('message', ({ data }) => {
  if (mine.has(data.ask)) calls.postMessage({ here: data.ask });
});
/** Enough for a page that is busy. */
const ANSWER_MS = 500;
const answers = (page: string) =>
  new Promise<boolean>((resolve) => {
    if (!calls) return resolve(false);
    const end = (here: boolean) => {
      clearTimeout(timer);
      calls.removeEventListener('message', hear);
      resolve(here);
    };
    const hear = ({ data }: MessageEvent) => {
      if (data.here === page) end(true);
    };
    const timer = setTimeout(end, ANSWER_MS, false);
    calls.addEventListener('message', hear);
    calls.postMessage({ ask: page });
  });

/**
 * Whether what that page wrote and the server never got is for this one to
 * send: its own is, and that of a page which is gone, unless another took over
 * from it first. From then on it is for this one alone. With `wait` the answer
 * comes when that page goes; over plain http it never does, and the next start
 * sees to it.
 */
export async function takeOver(page: string, { wait = false } = {}): Promise<boolean> {
  if (mine.has(page)) return true;
  if (!locks && wait) return new Promise(() => undefined);
  const taken = await (locks
    ? hold(page, { ifAvailable: !wait })
    : answers(page).then((open) => !open));
  if (taken) mine.add(page);
  return taken;
}
