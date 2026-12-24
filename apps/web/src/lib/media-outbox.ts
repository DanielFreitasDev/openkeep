import type { Attachment, FullNote } from '@openkeep/shared';
import { FILE_EXTENSIONS_LABEL, LIMITS, newId } from '@openkeep/shared';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import i18n from '../i18n/index.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useUploadsStore } from '../stores/uploads.js';
import { ApiError, isSignedOut } from './api.js';
import { uploadAttachment, uploadAudioApi, uploadFileApi } from './attachments-api.js';
import { formatBytes } from './bytes.js';
import type { AccountDb } from './local-db.js';
import {
  clearLocalMedia,
  localMediaUrl,
  registerLocalMedia,
  unregisterLocalMedia,
} from './media-registry.js';
import { noteMutationKeys } from './note-mutation-defaults.js';
import { inOrder } from './note-queue.js';
import { mergeNote } from './note-selectors.js';
import { notesQuery } from './notes-api.js';
import { registerNotesOverlay } from './notes-overlay.js';
import { type PictureSize, pictureSize, refusedPicture } from './pictures.js';
import { storageQuery } from './queries.js';

/**
 * The offline media queue (DECISIONS #63). FormData does not serialize, so a
 * picture or a recording cannot ride the mutation outbox; it is stored here as
 * a Blob plus the metadata to rebuild the request, in the account's IndexedDB
 * database, and shown from a local object URL until it uploads.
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
 *   off the note, as an online upload always did; a browser too full to store
 *   the item keeps it in memory, says so, and the unload guard holds the page
 *   while it is there.
 */

export type MediaKind = 'image' | 'audio' | 'file';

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
    hasThumb: r.kind === 'image',
    createdAt: r.createdAt,
    updatedAt: r.createdAt,
    photoAttachmentId: null,
    // Read by the server once it holds the file (media-text), never before.
    text: null,
    textStatus: null,
  };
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
    const missing = pending.filter((r) => !n.attachments.some((a) => a.id === r.id));
    return missing.length === 0
      ? n
      : { ...n, attachments: [...n.attachments, ...missing.map(toAttachment)] };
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
  input: { noteId: string; kind: MediaKind; file: File; size?: PictureSize | null },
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
  records.set(record.id, record);
  registerLocalMedia(record.id, file);
  uploads().mark(record.id, 'sending');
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
  return record.id;
}

/** Remove an item that never reached the server (the note's own "remove" button). */
export async function discardMedia(qc: QueryClient, noteId: string, id: string): Promise<void> {
  forget(id);
  unregisterLocalMedia(id, 0);
  setNote(qc, noteId, (n) => ({ attachments: n.attachments.filter((a) => a.id !== id) }));
  await state?.db?.media.del(id).catch(() => undefined);
}

/** The queue is done with an item, whichever way. */
function forget(id: string) {
  records.delete(id);
  memoryOnly.delete(id);
  lostTries.delete(id);
  uploads().clear(id);
}

const createPending = (qc: QueryClient, noteId: string) =>
  qc
    .getMutationCache()
    .getAll()
    .some(
      (m) =>
        m.state.status === 'pending' &&
        m.options.mutationKey?.join('/') === noteMutationKeys.create.join('/') &&
        (m.state.variables as { id?: string } | undefined)?.id === noteId,
    );

function upload(r: MediaRecord): Promise<Attachment> {
  const file = new File([r.blob], r.name || 'file', { type: r.type });
  if (r.kind === 'audio') return uploadAudioApi(r.noteId, file, r.id);
  if (r.kind === 'file') return uploadFileApi(r.noteId, file, r.id);
  return uploadAttachment(r.noteId, file, r.id);
}

/** Why the server would not take something, in the page's language (its own words are English). */
export function refusalMessage(
  qc: QueryClient,
  err: ApiError,
  kind: MediaKind | 'drawing',
): string {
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
    uploads().mark(r.id, 'sending');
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
        if (!records.has(r.id) || createPending(current.qc, r.noteId)) continue;
        try {
          const attachment = await inOrder(r.noteId, () => upload(r), 'media');
          backoffMs = 1000;
          forget(r.id);
          await current.db?.media.del(r.id).catch(() => undefined);
          setNote(current.qc, r.noteId, (n) => ({
            attachments: n.attachments.some((a) => a.id === attachment.id)
              ? n.attachments.map((a) => (a.id === attachment.id ? attachment : a))
              : [...n.attachments, attachment],
          }));
          unregisterLocalMedia(r.id);
          void current.qc.invalidateQueries({ queryKey: storageQuery.queryKey });
        } catch (err) {
          // It waits here for the next sign-in, like every other write.
          if (isSignedOut(err)) return;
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
          show(refusalMessage(current.qc, err, r.kind));
          if (err.code !== 'storage_quota_exceeded') {
            // Refused for what it is (type, size, the note's limit): no retry
            // will change that, so it leaves the note, as an online upload
            // refused on the spot always did — the message says why.
            await discardMedia(current.qc, r.noteId, r.id);
            continue;
          }
          // The account is full: keep it, on the note in this browser, and
          // try again when asked to or at the next start — space may have been
          // freed by then.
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
    uploads().mark(r.id, 'sending');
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

/** Test hook: the item behind an id, as queued. */
export function mediaRecord(id: string): MediaRecord | undefined {
  return records.get(id);
}

export { localMediaUrl };
