import { sql } from 'drizzle-orm';
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { notes } from './notes.js';

/**
 * One row per email already turned into a note — the idempotency ledger of
 * the note-by-email receiver. Mail transports retry, and a retried delivery
 * must not become a second note, so the Message-ID (hashed: it is attacker
 * sized text and nobody needs to read it back) is claimed here in the same
 * transaction that creates the note.
 *
 * `noteId` goes null when the note is deleted, but the row stays: a delivery
 * retried after the person deleted the note must not resurrect it. The daily
 * cleanup drops rows once no sane mail queue would still be retrying.
 */
export const inboundMessages = pgTable(
  'inbound_messages',
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** sha256 of the Message-ID, or of the raw message when it carries none. */
    messageHash: text().notNull(),
    noteId: uuid().references(() => notes.id, { onDelete: 'set null' }),
    receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('inbound_messages_user_message_idx').on(t.userId, t.messageHash),
    index('inbound_messages_received_idx').on(t.receivedAt),
  ],
);
