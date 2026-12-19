import { createHash } from 'node:crypto';
import type { WsEvent } from '@openkeep/shared';
import { and, asc, eq, exists, isNotNull, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { noteEmbeddings } from '../../db/schema/ai.js';
import { attachments } from '../../db/schema/attachments.js';
import { noteItems, noteMembers, notes } from '../../db/schema/notes.js';
import { userSettings } from '../../db/schema/settings.js';
import { EMBED_MAX_CHARS, noteAsText } from './prompts.js';
import type { AiService } from './service.js';
import { encodeVector } from './vectors.js';

/**
 * Text beyond the note's own words that goes into its embedding: a source
 * returns the strings for one note and the indexer appends them after the
 * note's own words. Every source runs only for notes already cleared to be
 * sent (owner opted in, nobody has protected it).
 */
export type ExtraTextSource = (db: Db, noteId: string) => Promise<string[]>;

/**
 * The words modules/media-text read out of the note's pictures (OCR) and
 * recordings (transcripts), in display order. Only finished reads: a pending
 * or failed one has no text, and a removed transcript was taken away on purpose.
 */
export const attachmentTextSource: ExtraTextSource = async (db, noteId) => {
  const rows = await db
    .select({ text: attachments.text })
    .from(attachments)
    .where(
      and(
        eq(attachments.noteId, noteId),
        eq(attachments.textStatus, 'done'),
        isNotNull(attachments.text),
      ),
    )
    .orderBy(asc(attachments.createdAt), asc(attachments.id));
  return rows.map((r) => r.text ?? '');
};

export const extraTextSources: ExtraTextSource[] = [attachmentTextSource];

/** What to enqueue: one note after an edit, or a sweep for whatever is missing or stale. */
export type AiIndexJob = { kind: 'note'; noteId: string } | { kind: 'sweep' };
export type EnqueueAiIndex = (job: AiIndexJob) => Promise<void>;

/** A note that may be sent: its owner opted in, and no member has protected it. */
const sendable = (): SQL => sql`(
  EXISTS (SELECT 1 FROM ${userSettings} WHERE ${userSettings.userId} = ${notes.ownerId} AND ${userSettings.aiEnabled})
  AND NOT EXISTS (SELECT 1 FROM ${noteMembers} WHERE ${noteMembers.noteId} = ${notes.id} AND ${noteMembers.locked})
)`;

/** The exact text sent for a note (title, body, items, then attachment text), capped. */
export async function embeddingText(db: Db, noteId: string): Promise<string> {
  const [note] = await db
    .select({ title: notes.title, bodyText: notes.bodyText, type: notes.type })
    .from(notes)
    .where(eq(notes.id, noteId));
  if (!note) return '';
  const items =
    note.type === 'list'
      ? await db
          .select({ text: noteItems.text, checked: noteItems.checked })
          .from(noteItems)
          .where(eq(noteItems.noteId, noteId))
          .orderBy(asc(noteItems.position))
      : [];
  const extra: string[] = [];
  for (const source of extraTextSources) extra.push(...(await source(db, noteId)));
  // A list's body text is '' unless it is a mixed note's text (DECISIONS #72),
  // which is what the note says as much as its items.
  const own = noteAsText({
    title: note.title,
    bodyText: note.bodyText,
    items,
  });
  return [own, ...extra.map((t) => t.trim()).filter((t) => t !== '')]
    .join('\n\n')
    .slice(0, EMBED_MAX_CHARS);
}

export function contentHash(model: string, prefix: string, text: string): string {
  return createHash('sha256').update(`${model}\n${prefix}${text}`).digest('hex');
}

export type IndexOutcome = 'indexed' | 'unchanged' | 'removed' | 'skipped';

/**
 * Bring one note's vector up to date. The privacy checks run here, at send
 * time, not when the job was queued: an owner who opted out or a member who
 * protected the note a second ago must win. A note that may no longer be sent
 * loses its vector too, so it stops being found by meaning.
 */
export async function indexNote(db: Db, ai: AiService, noteId: string): Promise<IndexOutcome> {
  const embeddings = ai.config.embeddings;
  if (!embeddings) return 'skipped';
  const [row] = await db
    .select({
      updatedAt: notes.updatedAt,
      trashedAt: notes.trashedAt,
      ok: sql<boolean>`${sendable()}`,
    })
    .from(notes)
    .where(eq(notes.id, noteId));
  if (!row) return 'skipped';
  if (!row.ok) {
    await db.delete(noteEmbeddings).where(eq(noteEmbeddings.noteId, noteId));
    return 'removed';
  }
  // A trashed note keeps the vector it had (it may come back) but sends nothing new.
  if (row.trashedAt) return 'skipped';

  const text = await embeddingText(db, noteId);
  const hash = contentHash(embeddings.model, embeddings.documentPrefix, text);
  const [existing] = await db
    .select({ contentHash: noteEmbeddings.contentHash })
    .from(noteEmbeddings)
    .where(eq(noteEmbeddings.noteId, noteId));
  if (existing?.contentHash === hash) {
    // Same words (a pin, a touch): nothing to send, but the sweep must stop asking.
    await db
      .update(noteEmbeddings)
      .set({ noteUpdatedAt: row.updatedAt })
      .where(eq(noteEmbeddings.noteId, noteId));
    return 'unchanged';
  }

  // Nothing to say (a photo alone): an empty vector, so it is not asked again.
  const [vector] = text.trim() === '' ? [new Float32Array(0)] : await ai.embedDocuments([text]);
  if (!vector) return 'skipped';
  const values = {
    model: embeddings.model,
    dims: vector.length,
    contentHash: hash,
    embedding: encodeVector(vector),
    noteUpdatedAt: row.updatedAt,
  };
  await db
    .insert(noteEmbeddings)
    .values({ noteId, ...values })
    .onConflictDoUpdate({ target: noteEmbeddings.noteId, set: values });
  return 'indexed';
}

/**
 * Notes whose vector is missing, from another model, or older than the note —
 * among those that may be sent. Oldest first, so a backlog drains in order.
 */
export async function staleNoteIds(
  db: Db,
  model: string,
  limit: number,
  ownerId?: string,
): Promise<string[]> {
  const rows = await db
    .select({ id: notes.id })
    .from(notes)
    .leftJoin(noteEmbeddings, eq(noteEmbeddings.noteId, notes.id))
    .where(
      and(
        isNull(notes.trashedAt),
        ownerId ? eq(notes.ownerId, ownerId) : undefined,
        sendable(),
        or(
          isNull(noteEmbeddings.noteId),
          ne(noteEmbeddings.model, model),
          // Milliseconds: the stamp goes through a JS Date on its way into
          // `note_updated_at`, and the microseconds Postgres keeps would make
          // every note look newer than its own vector forever.
          sql`date_trunc('milliseconds', ${notes.updatedAt}) > ${noteEmbeddings.noteUpdatedAt}`,
        ),
      ),
    )
    .orderBy(asc(notes.updatedAt))
    .limit(limit);
  return rows.map((r) => r.id);
}

/**
 * Index up to `limit` stale notes, one at a time. A provider failure stops
 * the sweep (the next run resumes); a note that fails alone is skipped.
 */
export async function sweepIndex(
  db: Db,
  ai: AiService,
  opts: { limit: number; ownerId?: string },
): Promise<{ indexed: number; removed: number; unchanged: number }> {
  const counts = { indexed: 0, removed: 0, unchanged: 0 };
  const model = ai.config.embeddings?.model;
  if (!model) return counts;
  for (const noteId of await staleNoteIds(db, model, opts.limit, opts.ownerId)) {
    const outcome = await indexNote(db, ai, noteId);
    if (outcome === 'indexed') counts.indexed++;
    else if (outcome === 'removed') counts.removed++;
    else if (outcome === 'unchanged') counts.unchanged++;
  }
  return counts;
}

/** An owner who opts out takes their notes' vectors with them. */
export async function dropOwnerEmbeddings(db: Db, ownerId: string): Promise<void> {
  await db.delete(noteEmbeddings).where(
    exists(
      db
        .select({ one: sql`1` })
        .from(notes)
        .where(and(eq(notes.id, noteEmbeddings.noteId), eq(notes.ownerId, ownerId))),
    ),
  );
}

/**
 * The note a realtime event says has new words (or a new lock), if any. The
 * indexer listens on the same stream the sockets and webhooks do, so every
 * route that publishes a content change re-indexes without knowing about it.
 */
export function noteIdToReindex(event: WsEvent): string | null {
  switch (event.type) {
    case 'note.added':
    case 'note.converted':
      return event.payload.note.id;
    case 'note.updated':
    case 'note.restored':
    case 'note.lock_changed':
      return event.payload.id;
    case 'item.added':
    case 'item.updated':
    case 'item.removed':
    case 'items.replaced':
    // An attachment's text (OCR, a transcript) is part of what the note says;
    // the content hash keeps an attachment with no words from costing a call.
    case 'attachment.added':
    case 'attachment.updated':
    case 'attachment.removed':
      return event.payload.noteId;
    default:
      return null;
  }
}
