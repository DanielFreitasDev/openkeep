import type { LabelSuggestion } from '@openkeep/shared';
import { and, eq, isNull, ne } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { noteEmbeddings } from '../../db/schema/ai.js';
import { labels, noteLabels } from '../../db/schema/labels.js';
import { noteMembers, notes } from '../../db/schema/notes.js';
import { indexNote } from './indexing.js';
import type { AiService } from './service.js';
import { decodeVector, dot } from './vectors.js';

export interface ScoredNote {
  noteId: string;
  score: number;
}

/**
 * Candidates ordered by similarity to the query, keeping only those above
 * `minScore`: without a floor every note is "related" to every query, and a
 * search that returns the whole board has answered nothing.
 */
export function rankBySimilarity(
  candidates: readonly { noteId: string; embedding: Buffer }[],
  query: Float32Array,
  minScore: number,
  limit: number,
): ScoredNote[] {
  return candidates
    .filter((c) => c.embedding.length === query.length * 4)
    .map((c) => ({ noteId: c.noteId, score: dot(decodeVector(c.embedding), query) }))
    .filter((c) => c.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** How many of a label's closest notes speak for it. */
const LABEL_NEIGHBOURS = 3;

/**
 * Each label scored by the mean similarity of its closest notes to this one —
 * a label is suggested because notes like this one already carry it. Pure, so
 * the scoring can be tested without a database.
 */
export function scoreLabels(
  note: Float32Array,
  labelled: readonly { labelId: string; embedding: Buffer }[],
  minScore: number,
  max = 3,
): LabelSuggestion[] {
  const byLabel = new Map<string, number[]>();
  for (const row of labelled) {
    if (row.embedding.length !== note.length * 4) continue;
    const sims = byLabel.get(row.labelId) ?? [];
    sims.push(dot(decodeVector(row.embedding), note));
    byLabel.set(row.labelId, sims);
  }
  const scored: LabelSuggestion[] = [];
  for (const [labelId, sims] of byLabel) {
    const top = sims.sort((a, b) => b - a).slice(0, LABEL_NEIGHBOURS);
    const score = top.reduce((sum, s) => sum + s, 0) / top.length;
    if (score >= minScore) scored.push({ labelId, score: Math.round(score * 1000) / 1000 });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, max);
}

/**
 * Labels of the requester's that fit a note they can open, from the notes
 * they already filed under them. Only `userId`'s labels and only notes on
 * `userId`'s board take part — labels are per account, so another member of
 * a shared note never lends theirs. The caller has already passed the note
 * through `assertNoteAccess`, which refuses a protected note.
 *
 * The note's vector is brought up to date first (the debounced job may not
 * have run since the last keystroke); that sends nothing when the words are
 * unchanged, and nothing at all unless the note's owner opted in.
 */
export async function suggestLabels(
  db: Db,
  ai: AiService,
  userId: string,
  noteId: string,
): Promise<LabelSuggestion[]> {
  const model = ai.config.embeddings?.model;
  if (!model) return [];
  const already = await db
    .select({ labelId: noteLabels.labelId })
    .from(noteLabels)
    .where(and(eq(noteLabels.noteId, noteId), eq(noteLabels.userId, userId)))
    .limit(1);
  if (already.length > 0) return [];

  await indexNote(db, ai, noteId);
  const [own] = await db
    .select({ embedding: noteEmbeddings.embedding })
    .from(noteEmbeddings)
    .where(and(eq(noteEmbeddings.noteId, noteId), eq(noteEmbeddings.model, model)));
  if (!own || own.embedding.length === 0) return [];

  const labelled = await db
    .select({ labelId: noteLabels.labelId, embedding: noteEmbeddings.embedding })
    .from(noteLabels)
    .innerJoin(labels, and(eq(labels.id, noteLabels.labelId), eq(labels.userId, userId)))
    .innerJoin(
      noteMembers,
      and(eq(noteMembers.noteId, noteLabels.noteId), eq(noteMembers.userId, userId)),
    )
    .innerJoin(notes, eq(notes.id, noteLabels.noteId))
    .innerJoin(
      noteEmbeddings,
      and(eq(noteEmbeddings.noteId, noteLabels.noteId), eq(noteEmbeddings.model, model)),
    )
    .where(
      and(
        eq(noteLabels.userId, userId),
        ne(noteLabels.noteId, noteId),
        isNull(notes.trashedAt),
        eq(noteMembers.locked, false),
      ),
    );
  return scoreLabels(decodeVector(own.embedding), labelled, ai.config.labelMinScore);
}
