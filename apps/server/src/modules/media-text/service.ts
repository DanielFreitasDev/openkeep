import type { Attachment, AttachmentTextStatus, ImageTextResult } from '@openkeep/shared';
import { LIMITS } from '@openkeep/shared';
import { and, asc, eq, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../../db/client.js';
import { attachments } from '../../db/schema/attachments.js';
import { AppError, errors } from '../../lib/errors.js';
import type { Storage } from '../../lib/storage.js';
import type { Realtime } from '../../realtime/registry.js';
import { contentAudience } from '../../realtime/registry.js';
import { attachmentColumns, toAttachmentDto } from '../attachments/service.js';
import { assertNoteAccess, assertNotTrashed } from '../notes/access.js';
import type { MediaEngines } from './engines.js';
import { normalizeEngineText } from './engines.js';

type AttachmentRow = typeof attachments.$inferSelect;
type Log = Pick<FastifyBaseLogger, 'warn'>;
type Publisher = Pick<Realtime, 'publishToUsers'>;

/**
 * The engines plus the way to hand one attachment to them later: pg-boss in
 * the server, "run it now" (or "remember it") in tests.
 */
export interface MediaText {
  engines: MediaEngines;
  enqueue: (attachmentId: string) => Promise<void>;
}

export const mediaTextErrors = {
  unavailable: (what: string) =>
    new AppError(
      409,
      'media_text_unavailable',
      'Not available on this server',
      `This server has no ${what} engine configured.`,
    ),
  failed: () =>
    new AppError(
      502,
      'media_text_failed',
      "Couldn't read the text",
      'The text engine failed on this attachment. Try again later.',
    ),
};

/** Whether this instance has an engine for this kind of attachment. */
export function readsKind(engines: MediaEngines, kind: string): boolean {
  if (kind === 'image') return engines.ocr !== null;
  if (kind === 'audio') return engines.transcriber !== null;
  return false;
}

function kindsRead(engines: MediaEngines): string[] {
  return [...(engines.ocr ? ['image'] : []), ...(engines.transcriber ? ['audio'] : [])];
}

async function readBytes(storage: Storage, key: string): Promise<Buffer> {
  const object = await storage.open('attachments', key);
  if (!object) throw new Error('attachment bytes are missing');
  const chunks: Buffer[] = [];
  for await (const chunk of object.stream as AsyncIterable<Buffer | string>) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

async function setTextState(
  db: Db,
  id: string,
  state: { text: string | null; textStatus: AttachmentTextStatus },
): Promise<AttachmentRow | null> {
  const [row] = await db
    .update(attachments)
    .set({ ...state, textUpdatedAt: new Date() })
    // A transcript removed while its read was in flight stays removed: the
    // person's "remove" is the later word.
    .where(
      and(
        eq(attachments.id, id),
        or(isNull(attachments.textStatus), ne(attachments.textStatus, 'removed')),
      ),
    )
    .returning();
  return row ?? null;
}

/**
 * Read the words out of one attachment with the instance's engine and store
 * them. A failure is recorded on the row (`failed`) rather than thrown — it
 * is an outcome the person sees and can retry, not a crash. Returns the row as
 * it now stands, or null when it is gone (deleted mid-read) or not readable.
 */
export async function extractAttachmentText(
  db: Db,
  storage: Storage,
  engines: MediaEngines,
  attachmentId: string,
  log?: Log,
): Promise<AttachmentRow | null> {
  const [row] = await db
    .select()
    .from(attachments)
    .where(eq(attachments.id, attachmentId))
    .limit(1);
  if (!row || !readsKind(engines, row.kind) || row.textStatus === 'removed') return null;
  try {
    const bytes = await readBytes(storage, row.storageKey);
    const raw =
      row.kind === 'image'
        ? await engines.ocr!.recognize(bytes)
        : await engines.transcriber!.transcribe(bytes, row.mime);
    return await setTextState(db, row.id, {
      text: normalizeEngineText(raw, LIMITS.attachmentTextMax),
      textStatus: 'done',
    });
  } catch (err) {
    log?.warn({ err, attachmentId, kind: row.kind }, 'reading attachment text failed');
    return setTextState(db, row.id, { text: null, textStatus: 'failed' });
  }
}

/** Tell everyone who can see the note's content that an attachment changed. */
async function publishUpdated(db: Db, realtime: Publisher | undefined, row: AttachmentRow) {
  if (!realtime) return;
  realtime.publishToUsers(await contentAudience(db, row.noteId), {
    type: 'attachment.updated',
    payload: { noteId: row.noteId, attachment: toAttachmentDto(row) },
  });
}

/** The `media-text` worker body: read one attachment, then tell the note's audience. */
export async function mediaTextJob(
  db: Db,
  storage: Storage,
  engines: MediaEngines,
  attachmentId: string,
  realtime?: Publisher,
  log?: Log,
): Promise<void> {
  const row = await extractAttachmentText(db, storage, engines, attachmentId, log);
  if (row) await publishUpdated(db, realtime, row);
}

/**
 * Mark a just-uploaded attachment as queued for reading, when this instance
 * reads its kind. The caller publishes the returned DTO first and only then
 * enqueues, so nobody can receive "done" before they have heard of the file.
 */
export async function markQueued(
  db: Db,
  engines: MediaEngines,
  attachment: Attachment,
): Promise<Attachment> {
  if (!readsKind(engines, attachment.kind)) return attachment;
  const [row] = await db
    .update(attachments)
    .set({ textStatus: 'pending', textUpdatedAt: new Date() })
    .where(and(eq(attachments.id, attachment.id), isNull(attachments.textStatus)))
    .returning();
  return row ? toAttachmentDto(row) : attachment;
}

/** A pending read older than this has lost its worker (a restart mid-job) and is queued again. */
const STALE_PENDING_MS = 30 * 60 * 1000;

/**
 * The background pass: media nobody has read yet — files that arrived by
 * import or email, everything uploaded before an engine was configured, and
 * reads a restart interrupted. Marks a batch pending and returns its ids for
 * the caller to enqueue; `failed` and `removed` rows are left alone (a retry
 * is the person's call).
 */
export async function claimBacklog(
  db: Db,
  engines: MediaEngines,
  limit: number,
  now = new Date(),
): Promise<string[]> {
  const kinds = kindsRead(engines);
  if (kinds.length === 0) return [];
  const staleBefore = new Date(now.getTime() - STALE_PENDING_MS);
  const rows = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(
      and(
        inArray(attachments.kind, kinds),
        or(
          isNull(attachments.textStatus),
          and(eq(attachments.textStatus, 'pending'), lt(attachments.textUpdatedAt, staleBefore)),
        ),
      ),
    )
    .orderBy(asc(attachments.createdAt))
    .limit(limit);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  await db
    .update(attachments)
    .set({ textStatus: 'pending', textUpdatedAt: now })
    .where(inArray(attachments.id, ids));
  return ids;
}

/**
 * Keep's "Grab image text": the words of every image on the note, in display
 * order (oldest first, as the stack shows them). Images already read answer
 * from the stored text; any other is read now, so the action works the
 * moment after an upload and again after a failure. Editors only — the
 * words are about to be written into the note.
 */
export async function grabImageText(
  db: Db,
  storage: Storage,
  engines: MediaEngines,
  userId: string,
  noteId: string,
  log?: Log,
): Promise<{ result: ImageTextResult; changed: AttachmentRow[] }> {
  if (!engines.ocr) throw mediaTextErrors.unavailable('OCR');
  const { note } = await assertNoteAccess(db, userId, noteId, 'editor');
  assertNotTrashed(note);
  const rows = await db
    .select(attachmentColumns)
    .from(attachments)
    .where(and(eq(attachments.noteId, noteId), inArray(attachments.kind, ['image', 'drawing'])))
    .orderBy(asc(attachments.createdAt), asc(attachments.id));
  const changed: AttachmentRow[] = [];
  const images: ImageTextResult['images'] = [];
  // Keep offers the action on drawings too. A photo drawn over has been
  // replaced by the drawing, so the drawing is read in the photo's place.
  const ids = new Set(rows.map((row) => row.id));
  const inkOver = new Map<string, AttachmentRow[]>();
  for (const row of rows) {
    const photoId = (row.drawingData as { photoAttachmentId?: string } | null)?.photoAttachmentId;
    if (row.kind === 'drawing' && photoId && ids.has(photoId))
      inkOver.set(photoId, [...(inkOver.get(photoId) ?? []), row]);
  }
  const placed = new Set([...inkOver.values()].flat().map((row) => row.id));
  const ordered = rows.flatMap((row) => {
    if (placed.has(row.id)) return [];
    return inkOver.get(row.id) ?? [row];
  });
  for (const row of ordered) {
    if (row.kind === 'drawing') {
      // A drawing changes with every save, so its render is read as it stands.
      try {
        const raw = await engines.ocr.recognize(await readBytes(storage, row.storageKey));
        images.push({
          attachmentId: row.id,
          text: normalizeEngineText(raw, LIMITS.attachmentTextMax),
        });
      } catch (err) {
        log?.warn({ err, attachmentId: row.id, kind: row.kind }, 'reading drawing text failed');
        throw mediaTextErrors.failed();
      }
      continue;
    }
    let text = row.textStatus === 'done' ? (row.text ?? '') : null;
    if (text === null) {
      const read = await extractAttachmentText(db, storage, engines, row.id, log);
      if (read) changed.push(read);
      if (read?.textStatus !== 'done') throw mediaTextErrors.failed();
      text = read.text ?? '';
    }
    images.push({ attachmentId: row.id, text });
  }
  return { result: { images }, changed };
}

/** The audio row behind a transcript action, for an editor of its note. */
async function audioForEditor(db: Db, userId: string, attachmentId: string) {
  const [row] = await db
    .select()
    .from(attachments)
    .where(eq(attachments.id, attachmentId))
    .limit(1);
  if (!row) throw errors.notFound();
  // Membership, the role and the lock, all in the one place they are checked.
  const { note } = await assertNoteAccess(db, userId, row.noteId, 'editor');
  assertNotTrashed(note);
  if (row.kind !== 'audio') throw errors.badRequest('Only recordings have a transcript');
  return row;
}

/** Transcribe a recording again (after a failure, or after "Remove"). */
export async function requestTranscript(
  db: Db,
  mediaText: MediaText,
  userId: string,
  attachmentId: string,
): Promise<AttachmentRow> {
  if (!mediaText.engines.transcriber) throw mediaTextErrors.unavailable('transcription');
  const row = await audioForEditor(db, userId, attachmentId);
  const [updated] = await db
    .update(attachments)
    .set({ text: null, textStatus: 'pending', textUpdatedAt: new Date() })
    .where(eq(attachments.id, row.id))
    .returning();
  return updated!;
}

/**
 * Take a transcript away. `removed` (not null) so the background pass, which
 * picks up never-read rows, does not quietly transcribe it again.
 */
export async function removeTranscript(
  db: Db,
  userId: string,
  attachmentId: string,
): Promise<AttachmentRow> {
  const row = await audioForEditor(db, userId, attachmentId);
  const [updated] = await db
    .update(attachments)
    .set({ text: null, textStatus: 'removed', textUpdatedAt: sql`now()` })
    .where(eq(attachments.id, row.id))
    .returning();
  return updated!;
}
