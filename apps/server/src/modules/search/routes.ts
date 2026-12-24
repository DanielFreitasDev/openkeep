import {
  findLabelByPath,
  LIMITS,
  labelSubtreeIds,
  parseSearchQuery,
  SEARCH_TYPES,
  type SearchType,
  WEB_LINK_POSIX_PATTERN,
  zFullNote,
} from '@openkeep/shared';
import { and, eq, exists, inArray, isNull, not, notInArray, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { App } from '../../app.js';
import type { Db } from '../../db/client.js';
import { noteEmbeddings } from '../../db/schema/ai.js';
import { attachments } from '../../db/schema/attachments.js';
import { labels, noteLabels } from '../../db/schema/labels.js';
import { noteItems, noteMembers, notes } from '../../db/schema/notes.js';
import { reminders } from '../../db/schema/reminders.js';
import { requestIsRevealed } from '../../lib/note-protection.js';
import { buildPrefixTsquery } from '../../lib/tsquery.js';
import { clientGone, requireAi } from '../ai/routes.js';
import { rankBySimilarity } from '../ai/semantic.js';
import type { AiService } from '../ai/service.js';
import { reciprocalRankFusion } from '../ai/vectors.js';
import { assembleFullNotes } from '../notes/service.js';

const zSearchQuery = z.object({
  q: z
    .string()
    .max(500)
    .default('')
    .describe(
      'Search terms (prefix matching). Supports operators: label:path, color:blue, has:image, ' +
        'is:pinned|unpinned|archived|unarchived, before:/after:YYYY-MM-DD, and - to exclude ' +
        '(-word, -label:work). Quote values with spaces: label:"to do". A label path may be ' +
        'nested (label:"Work/Clients") and always matches the sub-labels under it.',
    ),
  type: z.enum(SEARCH_TYPES).optional(),
  label: z.string().max(LIMITS.labelPathMax).optional(),
  color: z.string().max(30).optional(),
  /** User id of a collaborator the note is shared with (the "People" filter). */
  collaborator: z.string().max(64).optional(),
  semantic: z
    .enum(['true', 'false'])
    .optional()
    .describe(
      'Also find notes by meaning (an OpenKeep AI extra): the free text is embedded and ' +
        'notes similar to it are fused with the word matches by reciprocal rank. Needs an ' +
        'embedding model on the instance and AI features turned on for the account.',
    ),
});

/** Notes the meaning half may contribute to one search, before fusion. */
const SEMANTIC_CANDIDATES_MAX = 50;

/**
 * Server-side FTS escape hatch (the primary v1 search UX is client-side over
 * the corpus). Archived included, trashed and templates excluded, ranked,
 * limit 100.
 */
export function registerSearchRoutes(app: App, db: Db, ai?: AiService): void {
  app.get(
    '/api/search',
    {
      preHandler: [app.requireAuth],
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['search'],
        querystring: zSearchQuery,
        response: { 200: z.array(zFullNote.extend({ headline: z.string().nullable() })) },
      },
    },
    async (req, reply) => {
      const { q, type, label, color, collaborator } = req.query;
      const userId = req.user.id;

      // The operators travel inside `q` rather than as extra query params:
      // one query language, parsed by the same code the browser runs, so an
      // agent and a person typing the same string get the same notes.
      const query = parseSearchQuery(q);
      const freeText = query.text.join(' ').trim();
      // Asked for meaning: the gate (configured, opted in) answers before any work.
      const meaning =
        req.query.semantic === 'true' && freeText !== ''
          ? await requireAi(db, ai, userId, 'embeddings')
          : undefined;

      // Templates are excluded like the trash is: they are starting shapes
      // kept out of the board, not notes one expects to find by searching.
      const conditions = [
        eq(noteMembers.userId, userId),
        isNull(notes.trashedAt),
        eq(noteMembers.isTemplate, false),
      ];

      // A protected note is not merely redacted in the results — it is not a
      // result. Leaving the empty card in would answer the question the lock
      // exists to refuse: whether a note about *that* exists at all.
      if (!requestIsRevealed()) conditions.push(eq(noteMembers.locked, false));

      /**
       * Note, item or attachment text match, which is what "the note contains
       * it" means — a word read out of one of its images (Keep finds those) or
       * heard in one of its recordings counts. Membership is already the outer
       * condition, so the words of somebody else's pictures never answer.
       */
      const textMatches = (tsquery: string) =>
        sql`(${notes.searchTsv} @@ to_tsquery('openkeep', ${tsquery}) OR EXISTS (
            SELECT 1 FROM ${noteItems}
            WHERE ${noteItems.noteId} = ${notes.id}
              AND ${noteItems.searchTsv} @@ to_tsquery('openkeep', ${tsquery})
          ) OR EXISTS (
            SELECT 1 FROM ${attachments}
            WHERE ${attachments.noteId} = ${notes.id}
              AND ${attachments.searchTsv} @@ to_tsquery('openkeep', ${tsquery})
          ))`;

      const tsq = buildPrefixTsquery(query.text.join(' '));
      // Every filter but the words themselves: the meaning half of a hybrid
      // search draws from the same notes, minus the literal-match requirement.
      const wordMatch = tsq ? textMatches(tsq) : undefined;

      const excludedTsq = buildPrefixTsquery(query.exclude.join(' '), '|');
      if (excludedTsq) conditions.push(sql`NOT ${textMatches(excludedTsq)}`);

      const hasKind = (kind: SearchType): SQL => {
        if (kind === 'list') return eq(notes.type, 'list');
        if (kind === 'url') {
          // A list's addresses are in its items, as Keep counts them too.
          return sql`(${notes.hasLinks} OR ${notes.bodyText} ~* ${WEB_LINK_POSIX_PATTERN} OR EXISTS (
            SELECT 1 FROM ${noteItems}
            WHERE ${noteItems.noteId} = ${notes.id} AND ${noteItems.text} ~* ${WEB_LINK_POSIX_PATTERN}
          ))`;
        }
        if (kind === 'reminder') {
          return exists(
            db
              .select({ one: sql`1` })
              .from(reminders)
              .where(and(eq(reminders.noteId, notes.id), eq(reminders.userId, userId))),
          );
        }
        return exists(
          db
            .select({ one: sql`1` })
            .from(attachments)
            .where(and(eq(attachments.noteId, notes.id), eq(attachments.kind, kind))),
        );
      };

      /**
       * `label:Work/Clients` is a path now, and it matches the subtree — a
       * folder answers for what is filed under it. Resolution happens in JS
       * against the account's few labels (they are capped) rather than in SQL, so the
       * server and the browser agree on what a path means down to the
       * unique-bare-name fallback. A path nobody has resolves to no ids, which
       * `inArray` renders as "matches nothing" — the honest answer for a typo.
       */
      const labelPaths = [...(label ? [label] : []), ...query.labels, ...query.notLabels];
      const idsByPath = new Map<string, string[]>();
      if (labelPaths.length > 0) {
        const mine = (
          await db
            .select({
              id: labels.id,
              name: labels.name,
              parentId: labels.parentId,
              position: labels.position,
            })
            .from(labels)
            .where(eq(labels.userId, userId))
        ).map((l) => ({ ...l, parentId: l.parentId }));
        for (const path of labelPaths) {
          const found = findLabelByPath(mine, path);
          idsByPath.set(path, found ? labelSubtreeIds(mine, found.id) : []);
        }
      }

      const hasLabel = (path: string): SQL => {
        const ids = idsByPath.get(path) ?? [];
        if (ids.length === 0) return sql`false`;
        return exists(
          db
            .select({ one: sql`1` })
            .from(noteLabels)
            .where(
              and(
                eq(noteLabels.noteId, notes.id),
                eq(noteLabels.userId, userId),
                inArray(noteLabels.labelId, ids),
              ),
            ),
        );
      };

      // The `type=`/`label=`/`color=` params are the tile chips; they AND with
      // whatever the query string itself asked for.
      for (const kind of [...(type ? [type] : []), ...query.has]) conditions.push(hasKind(kind));
      for (const kind of query.notHas) conditions.push(not(hasKind(kind)));

      for (const path of [...(label ? [label] : []), ...query.labels]) {
        conditions.push(hasLabel(path));
      }
      for (const path of query.notLabels) conditions.push(not(hasLabel(path)));

      if (color) conditions.push(eq(noteMembers.color, color));
      if (query.colors.length > 0) conditions.push(inArray(noteMembers.color, query.colors));
      if (query.notColors.length > 0)
        conditions.push(notInArray(noteMembers.color, query.notColors));

      if (query.pinned !== undefined) conditions.push(eq(noteMembers.pinned, query.pinned));
      if (query.archived !== undefined) conditions.push(eq(noteMembers.archived, query.archived));

      // UTC day boundaries, spelled out with the Z: the client compares the
      // same ISO prefix, and the server's own timezone never enters into it.
      if (query.before) {
        conditions.push(sql`${notes.updatedAt} < ${`${query.before}T00:00:00Z`}::timestamptz`);
      }
      if (query.after) {
        conditions.push(sql`${notes.updatedAt} >= ${`${query.after}T00:00:00Z`}::timestamptz`);
      }

      if (collaborator) {
        // Self-join on note_members: the outer row is my membership, this one
        // is theirs, so the note is one we both hold.
        const shared = alias(noteMembers, 'shared_with');
        conditions.push(
          exists(
            db
              .select({ one: sql`1` })
              .from(shared)
              .where(and(eq(shared.noteId, notes.id), eq(shared.userId, collaborator))),
          ),
        );
      }

      const filters = [...conditions];
      if (wordMatch) conditions.push(wordMatch);

      const base = db
        .select({
          member: noteMembers,
          note: notes,
          headline: tsq
            ? sql<
                string | null
              >`ts_headline('openkeep', ${notes.bodyText}, to_tsquery('openkeep', ${tsq}), 'MaxFragments=1, MaxWords=18, MinWords=6')`
            : sql<string | null>`NULL`,
        })
        .from(noteMembers)
        .innerJoin(notes, eq(notes.id, noteMembers.noteId))
        .where(and(...conditions))
        .limit(100);

      const rows = tsq
        ? await base.orderBy(
            sql`ts_rank(${notes.searchTsv}, to_tsquery('openkeep', ${tsq})) DESC`,
            notes.updatedAt,
          )
        : await base.orderBy(sql`${notes.updatedAt} DESC`);

      let ranked = rows;
      if (meaning) {
        const service = meaning;
        const model = service.config.embeddings?.model ?? '';
        const vector = await service.embedQuery(userId, freeText, clientGone(reply));
        const candidates = await db
          .select({ noteId: notes.id, embedding: noteEmbeddings.embedding })
          .from(noteMembers)
          .innerJoin(notes, eq(notes.id, noteMembers.noteId))
          .innerJoin(
            noteEmbeddings,
            and(eq(noteEmbeddings.noteId, notes.id), eq(noteEmbeddings.model, model)),
          )
          .where(and(...filters));
        const byMeaning = rankBySimilarity(
          candidates,
          vector,
          service.config.semanticMinScore,
          SEMANTIC_CANDIDATES_MAX,
        ).map((c) => c.noteId);
        const fused = reciprocalRankFusion([rows.map((r) => r.note.id), byMeaning]).slice(0, 100);
        const have = new Set(rows.map((r) => r.note.id));
        const missing = fused.filter((id) => !have.has(id));
        const extra =
          missing.length === 0
            ? []
            : await db
                .select({ member: noteMembers, note: notes, headline: sql<string | null>`NULL` })
                .from(noteMembers)
                .innerJoin(notes, eq(notes.id, noteMembers.noteId))
                .where(and(eq(noteMembers.userId, userId), inArray(notes.id, missing)));
        const byId = new Map([...rows, ...extra].map((r) => [r.note.id, r]));
        ranked = fused.flatMap((id) => byId.get(id) ?? []);
      }

      const headlines = new Map(ranked.map((r) => [r.note.id, r.headline]));
      const assembled = await assembleFullNotes(db, userId, ranked);
      return assembled.map((n) => ({ ...n, headline: headlines.get(n.id) ?? null }));
    },
  );
}
