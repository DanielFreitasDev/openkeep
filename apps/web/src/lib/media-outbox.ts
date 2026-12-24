import type { Attachment, DrawingData, FullNote } from '@openkeep/shared';
import { FILE_EXTENSIONS_LABEL, LIMITS, newId } from '@openkeep/shared';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import i18n from '../i18n/index.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useUploadsStore } from '../stores/uploads.js';
import { ApiError, isSignedOut } from './api.js';
import {
  deleteAttachmentApi,
  updateDrawingApi,
  uploadAttachment,
  uploadAudioApi,
  uploadDrawingApi,
  uploadFileApi,
} from './attachments-api.js';
import { formatBytes } from './bytes.js';
import { readUnmade } from './drafts.js';
import { keepInk } from './kept-ink.js';
import type { AccountDb } from './local-db.js';
import {
  clearLocalMedia,
  localMediaUrl,
  registerLocalMedia,
  replaceLocalMedia,
  unregisterLocalMedia,
} from './media-registry.js';
import { createOf, noteMutationKeys } from './note-mutation-defaults.js';
import { inOrder } from './note-queue.js';
import { mergeNote, placeAttachment } from './note-selectors.js';
import { notesQuery } from './notes-api.js';
import { registerNotesOverlay } from './notes-overlay.js';
import { type PictureSize, pictureSize, refusedPicture } from './pictures.js';
import { storageQuery } from './queries.js';
import { isBeingRemoved } from './removals.js';

/**
 * The offline media queue (DECISIONS #63). FormData does not serialize, so a
 * picture, a recording or a drawing cannot ride the mutation outbox; it is
 * stored here as a Blob plus the metadata to rebuild the request, in the
 * account's IndexedDB database, and shown from a local object URL until it
 * uploads.
 *
 * - **Exactly once.** Every item carries a client-generated attachment id that
 *   the server treats as an idempotency key: a retry after a dropped response
 *   gets the first attempt's attachment back instead of a second copy.
 * - **In order.** An item waits while its note's create is still queued, and
 *   uploads through the note's write chain, so it never reaches a note the
 *   server does not have yet.
 * - **Nothing lost silently.** A transport failure (or a 5xx) keeps the item
 *   and retries with backoff, the picture saying "Upload failed." with Keep's
 *   "Retry" once a few tries have gone by; a full account keeps it visible on
 *   the note in this browser, says so, and tries again on "Retry" or at the
 *   next start; a refusal of the file itself (type, size) says why and takes it
 *   off the note, as an online upload always did (a drawing stays: it was made
 *   here, and nowhere else is there a copy); a browser too full to store the
 *   item keeps it in memory, says so, and the unload guard holds the page while
 *   it is there.
 * - **The last ink wins.** A drawing can be saved again while it waits, or
 *   while it is on its way: the item is replaced, and goes once more.
 */

export type MediaKind = 'image' | 'audio' | 'file' | 'drawing';

export interface MediaRecord {
  id: string;
  noteId: string;
  kind: MediaKind;
  name: string;
  type: string;
  width: number | null;
  height: number | null;
  createdAt: string;
  blob: Blob;
  /** A drawing's ink; the blob is its picture. */
  drawing?: DrawingData;
  /** When the drawing was last saved here. */
  savedAt?: string;
  /** The server has the drawing: its ink and picture are to be replaced. */
  update?: boolean;
  /** The attachment a new drawing comes right after. */
  after?: string | undefined;
  /** `failed`: the server refused it; it waits for the next start. */
  status: 'queued' | 'failed';
  failure?: string;
}

interface QueueState {
  qc: QueryClient;
  db: AccountDb | null;
  unsubscribe: () => void;
}

const records = new Map<string, MediaRecord>();
/** Items the browser refused to store: they live only as long as this page. */
const memoryOnly = new Set<string>();
let state: QueueState | null = null;
let draining = false;
let again = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let backoffMs = 1000;
const MAX_BACKOFF_MS = 60_000;
/** Tries in a row that came to nothing, by item. */
const lostTries = new Map<string, number>();
/** A hiccup is nobody's business; from this many on, the picture says so. */
const TRIES_BEFORE_SAYING = 3;

const uploads = () => useUploadsStore.getState();

const show = (message: string) => useSnackbarStore.getState().show({ message });

function isQuotaError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  );
}

function toAttachment(r: MediaRecord): Attachment {
  return {
    id: r.id,
    kind: r.kind,
    mime: r.type,
    width: r.width,
    height: r.height,
    filename: r.kind === 'file' ? r.name : null,
    hasThumb: r.kind === 'image' || r.kind === 'drawing',
    createdAt: r.createdAt,
    updatedAt: r.savedAt ?? r.createdAt,
    photoAttachmentId: r.drawing?.photoAttachmentId ?? null,
    // Read by the server once it holds the file (media-text), never before.
    text: null,
    textStatus: null,
  };
}

/** The note's attachments with a waiting item on them, as it looks here. */
function withItem(list: Attachment[], r: MediaRecord): Attachment[] {
  const there = list.find((a) => a.id === r.id);
  if (!there) return placeAttachment(list, toAttachment(r), r.after);
  if (there.updatedAt === (r.savedAt ?? there.updatedAt)) return list;
  const { mime, width, height, updatedAt, photoAttachmentId } = toAttachment(r);
  return placeAttachment(list, { ...there, mime, width, height, updatedAt, photoAttachmentId });
}

/**
 * Put every waiting item back on its note. Runs over every corpus the server
 * sends (see `notesQuery`), which does not know about them yet.
 */
export function overlayLocalMedia(list: FullNote[]): FullNote[] {
  if (records.size === 0) return list;
  const byNote = new Map<string, MediaRecord[]>();
  for (const r of records.values()) {
    const forNote = byNote.get(r.noteId) ?? [];
    forNote.push(r);
    byNote.set(r.noteId, forNote);
  }
  return list.map((n) => {
    const pending = byNote.get(n.id);
    if (!pending) return n;
    const attachments = pending
      .filter((r) => !isBeingRemoved(r.id))
      .reduce(withItem, n.attachments);
    return attachments === n.attachments ? n : { ...n, attachments };
  });
}

registerNotesOverlay(overlayLocalMedia);

function setNote(qc: QueryClient, noteId: string, fn: (n: FullNote) => Partial<FullNote>) {
  qc.setQueryData(notesQuery.queryKey, (old) => {
    const note = old?.find((n) => n.id === noteId);
    if (!old || !note) return old;
    return mergeNote(old, noteId, fn(note));
  });
}

export function isLocalMedia(id: string): boolean {
  return records.has(id);
}

/** True while something added in this browser has not reached the server. */
export function hasUnsyncedMedia(): boolean {
  return records.size > 0;
}

/** True when closing the page would lose an item (the browser would not store it). */
export function hasMemoryOnlyMedia(): boolean {
  return memoryOnly.size > 0;
}

/**
 * Add a picture, a recording or a file to a note. It shows at once (from the
 * local blob), survives a reload or a closed browser, and uploads once the
 * note exists on the server and the connection allows.
 */
export async function enqueueMedia(
  qc: QueryClient,
  input: {
    noteId: string;
    kind: Exclude<MediaKind, 'drawing'>;
    file: File;
    size?: PictureSize | null;
  },
): Promise<string> {
  const { noteId, kind, file } = input;
  const size = input.size ?? (kind === 'image' ? await pictureSize(file) : null);
  const record: MediaRecord = {
    id: newId(),
    noteId,
    kind,
    name: file.name,
    type: file.type || (kind === 'audio' ? 'audio/webm' : 'application/octet-stream'),
    width: size?.width ?? null,
    height: size?.height ?? null,
    createdAt: new Date().toISOString(),
    blob: file,
    status: 'queued',
  };
  await enqueue(qc, record);
  return record.id;
}

/**
 * Save a drawing on its note: a new one, or new ink for one it has. The
 * caller names it, so it can go on being drawn while it is on its way.
 */
export function enqueueDrawing(
  qc: QueryClient,
  input: {
    noteId: string;
    id: string;
    file: File;
    size: PictureSize;
    drawing: DrawingData;
    after?: string | undefined;
  },
): Promise<void> {
  const { noteId, id, file, size, drawing, after } = input;
  const waiting = records.get(id);
  const onServer = waiting
    ? waiting.update === true
    : qc
        .getQueryData(notesQuery.queryKey)
        ?.some((n) => n.id === noteId && n.attachments.some((a) => a.id === id));
  const savedAt = new Date().toISOString();
  return enqueue(qc, {
    id,
    noteId,
    kind: 'drawing',
    name: file.name,
    type: file.type,
    ...size,
    createdAt: waiting?.createdAt ?? savedAt,
    savedAt,
    blob: file,
    drawing,
    after,
    update: onServer === true,
    status: 'queued',
  });
}

async function enqueue(qc: QueryClient, record: MediaRecord): Promise<void> {
  records.set(record.id, record);
  lostTries.delete(record.id);
  replaceLocalMedia(record.id, record.blob);
  onItsWay(record);
  const showOnNote = () =>
    qc.setQueryData(notesQuery.queryKey, (old) => (old ? overlayLocalMedia(old) : old));
  showOnNote();

  const db = state?.db ?? null;
  if (db) {
    try {
      await db.media.set(record.id, record);
    } catch (err) {
      memoryOnly.add(record.id);
      if (!onlineManager.isOnline() || isQuotaError(err)) show(i18n.t('notes:mediaNotStored'));
    }
  } else {
    memoryOnly.add(record.id);
  }
  // Again, now that a create queued in the same tick has surely put its
  // optimistic note in the cache.
  showOnNote();
  void drain();
}

/** Keep greys a photo out while it is sent, but has a drawing there at once. */
function onItsWay({ id, kind }: MediaRecord) {
  if (kind === 'drawing') uploads().clear(id);
  else uploads().mark(id, 'sending');
}

/** Drop an item that is still to be sent (the note's own "remove" button). */
export async function discardMedia(qc: QueryClient, noteId: string, id: string): Promise<void> {
  forget(id);
  unregisterLocalMedia(id, 0);
  setNote(qc, noteId, (n) => ({ attachments: n.attachments.filter((a) => a.id !== id) }));
  await state?.db?.media.del(id).catch(() => undefined);
}

/**
 * An item taken off its note leaves the disk at once, while "Undo" is still on
 * offer: a page closed in that time must not bring it back. Undo stores it again.
 */
export async function storeMedia(id: string, on: boolean): Promise<void> {
  const record = records.get(id);
  const media = state?.db?.media;
  if (!record || !media) return;
  await (on ? media.set(id, record) : media.del(id)).catch(() => undefined);
}

/** The queue is done with an item, whichever way. */
function forget(id: string) {
  records.delete(id);
  memoryOnly.delete(id);
  lostTries.delete(id);
  uploads().clear(id);
}

/** Its note is still to be made: on its way, or refused, until "Retry" or the next boot. */
const noteToCome = (qc: QueryClient, noteId: string) => {
  const create = createOf(qc, noteId);
  return create ? create.state.status !== 'success' : readUnmade(noteId) !== null;
};

function upload(r: MediaRecord): Promise<Attachment> {
  const file = new File([r.blob], r.name || 'file', { type: r.type });
  if (r.drawing) {
    return r.update
      ? updateDrawingApi(r.id, file, r.drawing)
      : uploadDrawingApi(r.noteId, file, r.drawing, r);
  }
  if (r.kind === 'audio') return uploadAudioApi(r.noteId, file, r.id);
  if (r.kind === 'file') return uploadFileApi(r.noteId, file, r.id);
  return uploadAttachment(r.noteId, file, r.id);
}

/** Why the server would not take something, in the page's language (its own words are English). */
function refusalMessage(qc: QueryClient, err: ApiError, kind: MediaKind): string {
  if (err.code === 'storage_quota_exceeded') {
    const quota = qc.getQueryData(storageQuery.queryKey)?.quotaBytes ?? null;
    void qc.invalidateQueries({ queryKey: storageQuery.queryKey });
    return quota === null
      ? i18n.t('notes:storageFull')
      : i18n.t('notes:storageFullOf', { quota: formatBytes(quota, i18n.language) });
  }
  if (err.code === 'attachment_limit_reached') {
    return i18n.t('notes:tooManyAttachments', { max: LIMITS.attachmentsPerNoteMax });
  }
  if (err.code === 'unsupported_media_type' || err.code === 'payload_too_large') {
    if (kind === 'image') return refusedPicture();
    if (kind === 'file') {
      return i18n.t('notes:cannotUploadFile', {
        types: FILE_EXTENSIONS_LABEL,
        size: LIMITS.fileMaxBytes / 1024 / 1024,
      });
    }
  }
  return i18n.t(
    kind === 'image' || kind === 'drawing' ? 'notes:uploadFailed' : 'notes:mediaUploadFailed',
  );
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void drain();
  }, backoffMs);
  backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
}

/** Keep's "Retry" under a note's pictures: each one that did not get through goes again, now. */
export function retryUploads(noteId: string) {
  for (const r of records.values()) {
    if (r.noteId !== noteId || uploads().byId[r.id] !== 'failed') continue;
    r.status = 'queued';
    lostTries.delete(r.id);
    onItsWay(r);
  }
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  backoffMs = 1000;
  void drain();
}

/** Upload what can go now, oldest first. Safe to call any time; runs one at a time. */
export async function drain(): Promise<void> {
  if (draining) {
    again = true;
    return;
  }
  const current = state;
  if (!current || !onlineManager.isOnline()) return;
  draining = true;
  try {
    do {
      again = false;
      const queue = [...records.values()]
        .filter((r) => r.status === 'queued')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      for (const r of queue) {
        if (state !== current || !onlineManager.isOnline()) return;
        if (records.get(r.id) !== r || isBeingRemoved(r.id)) continue;
        if (noteToCome(current.qc, r.noteId)) continue;
        try {
          const attachment = await inOrder(r.noteId, () => upload(r), 'media');
          if (state !== current) return;
          backoffMs = 1000;
          const now = records.get(r.id);
          if (!now) {
            // Taken off the note while it was on its way.
            await deleteAttachmentApi(attachment.id).catch(() => undefined);
            continue;
          }
          if (now !== r) {
            // Drawn on since: the server has the version before this one.
            await replaceRecord(current, { ...now, update: true });
            again = true;
            continue;
          }
          forget(r.id);
          await current.db?.media.del(r.id).catch(() => undefined);
          if (r.drawing) void keepInk(attachment, r.drawing).catch(() => undefined);
          if (!isBeingRemoved(r.id)) {
            setNote(current.qc, r.noteId, (n) => ({
              attachments: placeAttachment(n.attachments, attachment, r.after),
            }));
          }
          unregisterLocalMedia(r.id);
          void current.qc.invalidateQueries({ queryKey: storageQuery.queryKey });
        } catch (err) {
          // It waits here for the next sign-in, like every other write.
          if (isSignedOut(err)) return;
          const now = records.get(r.id);
          // Taken off the note while it was on its way: that settles it.
          if (!now) continue;
          const transient = !(err instanceof ApiError) || err.status >= 500 || err.status === 429;
          if (transient) {
            if (memoryOnly.has(r.id)) show(i18n.t('notes:mediaNotStored'));
            const tries = (lostTries.get(r.id) ?? 0) + 1;
            lostTries.set(r.id, tries);
            if (tries >= TRIES_BEFORE_SAYING) uploads().mark(r.id, 'failed');
            scheduleRetry();
            return;
          }
          const noteGone =
            err.status === 404 &&
            !current.qc.getQueryData(notesQuery.queryKey)?.some((n) => n.id === r.noteId);
          if (noteGone) {
            // Deleted for good elsewhere: there is nothing left to attach it to.
            await discardMedia(current.qc, r.noteId, r.id);
            continue;
          }
          if (err.status === 404 && r.update) {
            // Deleted elsewhere while it was drawn on here: the new ink brings it back.
            await replaceRecord(current, { ...now, update: false });
            again = true;
            continue;
          }
          if (now !== r) {
            // Drawn on since: what was refused is not what is there now.
            again = true;
            continue;
          }
          show(refusalMessage(current.qc, err, r.kind));
          const kept =
            err.code === 'storage_quota_exceeded' || (r.kind === 'drawing' && err.status !== 403);
          if (!kept) {
            // Refused for what it is (type, size, the note's limit), or for who
            // sends it: no retry will change that, so it leaves the note, as an
            // online upload refused on the spot always did — the message says why.
            await discardMedia(current.qc, r.noteId, r.id);
            continue;
          }
          // The account is full, or it is a drawing: keep it, on the note in
          // this browser, and try again when asked to or at the next start —
          // space may have been freed by then.
          r.status = 'failed';
          uploads().mark(r.id, 'failed');
          r.failure = err.code;
          await current.db?.media.set(r.id, r).catch(() => undefined);
        }
      }
    } while (again);
  } finally {
    draining = false;
  }
}

/** The same item from here on, with something changed about how it goes. */
async function replaceRecord({ db }: QueueState, record: MediaRecord): Promise<void> {
  records.set(record.id, record);
  await db?.media.set(record.id, record).catch(() => undefined);
}

/**
 * Start the queue for the signed-in account: load what an earlier page left
 * (a closed browser, an interrupted upload), retry what the server refused
 * last time, and upload whenever the connection or a note's create allows.
 */
export async function startMediaOutbox(qc: QueryClient, db: AccountDb): Promise<void> {
  state?.unsubscribe();
  state = null;
  // Anything queued before the account was confirmed lives only in memory so
  // far; it belongs to this account, so try to store it now.
  for (const id of [...memoryOnly]) {
    const r = records.get(id);
    if (!r) continue;
    try {
      await db.media.set(id, r);
      memoryOnly.delete(id);
    } catch {
      // Still memory-only; the unload guard keeps covering it.
    }
  }
  const stored = await db.media.values<MediaRecord>().catch(() => [] as MediaRecord[]);
  for (const r of stored) {
    if (!r?.id || !(r.blob instanceof Blob)) continue;
    // A refusal is retried once per start: the account may have room now.
    records.set(r.id, { ...r, status: 'queued' });
    registerLocalMedia(r.id, r.blob);
    onItsWay(r);
  }
  if (stored.length > 0) {
    qc.setQueryData(notesQuery.queryKey, (old) => (old ? overlayLocalMedia(old) : old));
  }
  const onOnline = () => void drain();
  window.addEventListener('online', onOnline);
  const unsubOnline = onlineManager.subscribe((online) => {
    if (online) void drain();
  });
  // A note's create landing releases the items waiting for it.
  const unsubMutations = qc.getMutationCache().subscribe((event) => {
    const m = event.mutation;
    if (
      event.type === 'updated' &&
      m?.state.status === 'success' &&
      m.options.mutationKey?.join('/') === noteMutationKeys.create.join('/')
    ) {
      void drain();
    }
  });
  state = {
    qc,
    db,
    unsubscribe: () => {
      window.removeEventListener('online', onOnline);
      unsubOnline();
      unsubMutations();
    },
  };
  void drain();
}

/** Forget everything in memory (sign-out, account switch, tests). */
export function stopMediaOutbox() {
  state?.unsubscribe();
  state = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  backoffMs = 1000;
  records.clear();
  memoryOnly.clear();
  lostTries.clear();
  uploads().reset();
  clearLocalMedia();
}

/** The item behind an id while it waits: a drawing's ink is there, too. */
export function mediaRecord(id: string): MediaRecord | undefined {
  return records.get(id);
}

export { localMediaUrl };
