import { sql } from 'drizzle-orm';
import { check, customType, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { notes } from './notes.js';

/** Raw bytes; node-postgres hands a `Buffer` back. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

/**
 * One embedding per note, for searching by meaning and suggesting labels.
 *
 * The vector is `dims` little-endian float32 values, L2-normalized, in a plain
 * `bytea` — not a pgvector column, because migrations run on every install at
 * boot and a stock postgres:18 has no such extension. Similarity is computed
 * in the server over the requester's own notes (DECISIONS.md, "Embeddings without pgvector").
 *
 * The note's content is shared by its members, so the vector is too: who may
 * READ it is decided at query time by `note_members`, like everything else.
 * A note with no text (a photo alone) gets an empty vector (`dims` 0): it
 * matches nothing, and the sweep stops looking at it until it changes.
 */
export const noteEmbeddings = pgTable(
  'note_embeddings',
  {
    noteId: uuid()
      .primaryKey()
      .references(() => notes.id, { onDelete: 'cascade' }),
    /** The embedding model that produced the vector; another model's vectors never mix. */
    model: text().notNull(),
    dims: integer().notNull(),
    /** sha256 of the model and the exact text sent, so unchanged notes are never re-sent. */
    contentHash: text().notNull(),
    embedding: bytea().notNull(),
    /**
     * The note's own `updated_at` when its text was read for this vector. The
     * periodic sweep re-embeds a note whose `updated_at` has moved past it.
     */
    noteUpdatedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    check(
      'note_embeddings_dims_check',
      sql`${t.dims} >= 0 and octet_length(${t.embedding}) = ${t.dims} * 4`,
    ),
  ],
);
