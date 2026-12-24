import { onlineManager } from '@tanstack/react-query';

/**
 * Whether the page has a connection, as the interface tells it (MATRIX OFF-01).
 *
 * Keep notices a dropped connection about three seconds after it happens and a
 * restored one at once (keep.google.com, 2026-12-19: 3.2s), so a blink of the
 * Wi-Fi never takes the text field away in the middle of a word. Writes do not
 * wait for that: React Query pauses them on the browser's own event.
 *
 * The browser only knows about network cards: with none of them up it reports
 * "offline" even when the server is this very computer. So the wait is spent
 * asking the server, and when it answers nothing is locked and the paused
 * writes go out.
 */
export const OFFLINE_NOTICE_MS = 3200;

let online = typeof navigator === 'undefined' || navigator.onLine;
/** Counts the drops and the returns, so an answer to an older one is ignored. */
let turn = 0;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (online === next) return;
  online = next;
  for (const listener of listeners) listener();
}

/** HEAD, so the service worker (which answers GETs, from its cache too) stays out of it. */
const serverAnswers = () =>
  fetch('/api/healthz', {
    method: 'HEAD',
    cache: 'no-store',
    signal: AbortSignal.timeout(OFFLINE_NOTICE_MS),
  }).then(
    (response) => response.ok,
    () => false,
  );

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function dropped() {
  const mine = ++turn;
  const notice = wait(OFFLINE_NOTICE_MS);
  if (await serverAnswers()) {
    if (mine !== turn) return;
    onlineManager.setOnline(true);
    set(true);
    return;
  }
  await notice;
  if (mine === turn) set(false);
}

function restored() {
  turn += 1;
  set(true);
}

/** Asks again and again whether the server is back, less and less often. */
async function away() {
  const mine = ++turn;
  onlineManager.setOnline(false);
  set(false);
  for (let ms = 2000; ; ms = Math.min(ms * 2, 30_000)) {
    await wait(ms);
    if (mine !== turn) return;
    if (!(await serverAnswers())) continue;
    if (mine !== turn) return;
    onlineManager.setOnline(true);
    restored();
    return;
  }
}

/**
 * Whether the server is out of reach although the browser has a network: how
 * being away from home looks to whoever runs their own, and a restart to
 * everybody. The page is then offline like any other, until the server answers
 * again (no event of the browser's will say so).
 */
export async function serverGone(): Promise<boolean> {
  const mine = turn;
  if (onlineManager.isOnline() && (await serverAnswers())) return false;
  if (mine === turn && onlineManager.isOnline()) void away();
  return true;
}

/** Starts following the browser's events; called once, before the first render. */
export function watchConnection() {
  window.addEventListener('offline', () => void dropped());
  window.addEventListener('online', restored);
  // Opened with no connection: nothing is being typed yet, so there is nothing
  // to spare. The page says so at once and takes it back if the server answers.
  if (!navigator.onLine) void dropped();
}

export const connection = {
  isOnline: () => online,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
