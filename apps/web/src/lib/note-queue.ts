import { onlineManager } from '@tanstack/react-query';
import { ApiError, isSignedOut } from './api.js';
import { serverGone } from './connection.js';

/**
 * One note, one queue: writes to the same note leave in the order they were
 * made.
 *
 * React Query resumes paused mutations concurrently, so an outbox drained on
 * reconnect used to put three PATCHes for one note on the wire at once and let
 * the server apply whichever arrived last — "last writer wins" quietly became
 * "last arriver wins", and the order of arrival is not the order somebody
 * typed. That is how an offline edit could end up overwritten by an earlier
 * value of the same field. Chaining by note id costs nothing at this volume
 * (saves are debounced) and leaves writes to *other* notes untouched, so a
 * slow request never holds up a different card.
 *
 * Inside a note, what cannot disturb each other does not wait either: a pasted
 * list of a hundred lines is a hundred creates at once, and a tick does not
 * wait for a recording to upload. A `note` write waits for all that came
 * before it and holds back all that comes after; an `items` write (a tick
 * carries the indented items along, so it needs the list as it was) does that
 * for the list's own writes; a write to one item only for that item's; and
 * uploads queue among themselves — each of them after the note exists.
 *
 * A request that got lost keeps its place and is sent again from there
 * (`delivered`): the words typed into a new item have nowhere to go until the
 * item is made. (Uploads have a way of their own, `media-outbox.ts`.) A link
 * that failed for good must not stall the queue, so what is chained never
 * rejects; the caller still gets the real rejection and `onError` fires.
 */
export type WriteLane = 'note' | 'items' | 'media' | { item: string };

interface NoteQueue {
  waiting: number;
  note: Promise<unknown>;
  items: Promise<unknown>;
  media: Promise<unknown>;
  /** The last write to each item since the last one to the whole list. */
  item: Map<string, Promise<unknown>>;
}

const noteWriteQueues = new Map<string, NoteQueue>();

/** How long to wait, each time, before a lost request goes again. */
export const RESEND_AFTER_MS = [1000, 2000, 4000];

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const backOnline = () =>
  new Promise<void>((resolve) => {
    const stop = onlineManager.subscribe((online) => {
      if (!online) return;
      stop();
      resolve();
    });
  });

/** No answer at all, or one from the proxy in front of a server that is not up. */
const gotLost = (err: unknown) =>
  !(err instanceof ApiError) || [502, 503, 504].includes(err.status);

/**
 * Sends a request until it is answered. A refusal is an answer; a request that
 * got lost is sent again, and with no connection, or no server at the other end
 * of it, waits for both to be back. Only one that is lost over and over while
 * the server answers others fails. One that meets a session that is over was
 * not refused either: it stays in the outbox for the next sign-in, and this
 * page has nothing more to send.
 */
async function delivered<T>(send: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await send();
    } catch (err) {
      if (isSignedOut(err)) return new Promise(() => {});
      if (!gotLost(err)) throw err;
      const again = onlineManager.isOnline() ? RESEND_AFTER_MS[tries] : undefined;
      if (again !== undefined) {
        await wait(again);
        continue;
      }
      if (!(await serverGone())) throw err;
      if (!onlineManager.isOnline()) await backOnline();
      tries = -1;
    }
  }
}

const queueTail = (q: NoteQueue, lane: 'note' | 'items') => {
  const items = [...q.item.values()];
  if (lane === 'note') return Promise.all([q.note, q.items, q.media, ...items]);
  return items.length > 0 ? Promise.all([q.items, ...items]) : q.items;
};

export function inOrder<T>(
  noteId: string,
  run: () => Promise<T>,
  lane: WriteLane = 'note',
): Promise<T> {
  let queue = noteWriteQueues.get(noteId);
  if (!queue) {
    const now = Promise.resolve();
    queue = { waiting: 0, note: now, items: now, media: now, item: new Map() };
    noteWriteQueues.set(noteId, queue);
  }
  const q = queue;
  const previous =
    typeof lane === 'object'
      ? (q.item.get(lane.item) ?? q.items)
      : lane === 'media'
        ? q.media
        : queueTail(q, lane);
  const result = previous.then(() => (lane === 'media' ? run() : delivered(run)));
  const settled = result.then(
    () => undefined,
    () => undefined,
  );
  if (typeof lane === 'object') q.item.set(lane.item, settled);
  else if (lane === 'media') q.media = settled;
  else {
    q.item.clear();
    q.items = settled;
    if (lane === 'note') {
      q.note = settled;
      q.media = settled;
    }
  }
  q.waiting += 1;
  void settled.then(() => {
    q.waiting -= 1;
    if (q.waiting === 0 && noteWriteQueues.get(noteId) === q) noteWriteQueues.delete(noteId);
  });
  return result;
}

/**
 * Resolves once the writes already made to this note have reached the server
 * (or failed) — what a server-side read of the note (Copy to Google Docs, an AI
 * summary or title) waits for, so it works on what the person just typed rather
 * than the save before it. A macrotask first: React Query starts a mutation's
 * function a few microtasks after `mutate`, and the queue only knows it from
 * then on.
 */
export async function noteWritesSettled(noteId: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  const queue = noteWriteQueues.get(noteId);
  if (queue) await queueTail(queue, 'note');
}
