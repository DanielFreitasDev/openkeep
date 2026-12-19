import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { notes } from './notes.js';

const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});

/** Files on notes. Display order = created_at (Keep parity). */
export const attachments = pgTable(
  'attachments',
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    noteId: uuid()
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    kind: text().notNull(),
    /** Opaque UUID storage keys (never user-controlled names). */
    storageKey: text().notNull(),
    thumbKey: text(),
    mime: text().notNull(),
    size: bigint({ mode: 'number' }).notNull(),
    width: integer(),
    height: integer(),
    /** Stroke vectors for kind='drawing' (the file is its PNG render); null otherwise. */
    drawingData: jsonb(),
    /**
     * Display name of a kind='file' attachment — what the chip shows and what
     * the download is named. Never a storage key: those stay opaque uuids.
     */
    filename: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Bumped when a drawing is re-saved — clients cache-bust file/thumb URLs with it. */
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /**
     * The words in the attachment, read by an instance engine: the text found
     * in an image (OCR) or the transcript of a recording. One line per line.
     */
    text: text(),
    /**
     * null = never attempted (the background pass picks these up while an
     * engine is configured); pending / done / failed; removed = a transcript
     * taken away on purpose, which nothing brings back unasked.
     */
    textStatus: text(),
    /** When `textStatus` last changed — how a pending row whose worker died is noticed. */
    textUpdatedAt: timestamp({ withTimezone: true }),
    /** The text's share of the note's search: the note matches when one of these does. */
    searchTsv: tsvector().generatedAlwaysAs(
      sql`setweight(to_tsvector('openkeep', coalesce(text, '')), 'C')`,
    ),
  },
  (t) => [
    check('attachments_kind_check', sql`${t.kind} in ('image', 'audio', 'drawing', 'file')`),
    // A file is the only kind whose name is content: nothing else identifies it.
    check('attachments_filename_check', sql`(${t.kind} <> 'file') = (${t.filename} is null)`),
    check(
      'attachments_text_status_check',
      sql`${t.textStatus} in ('pending', 'done', 'failed', 'removed')`,
    ),
    check('attachments_text_len_check', sql`char_length(${t.text}) <= 20000`),
    index('attachments_note_idx').on(t.noteId, t.createdAt),
    index('attachments_search_idx').using('gin', t.searchTsv),
    // The background pass's queue: media nobody has read yet.
    index('attachments_text_backlog_idx')
      .on(t.createdAt)
      .where(sql`${t.textStatus} is null and ${t.kind} in ('image', 'audio')`),
  ],
);

/**
 * Global link-preview cache keyed by sha256(normalized url). Image/favicon are
 * stored as URL strings — the browser loads them; the server never proxies.
 */
export const linkPreviews = pgTable(
  'link_previews',
  {
    urlHash: text().primaryKey(),
    url: text().notNull(),
    status: text().notNull().default('pending'),
    title: text(),
    description: text(),
    siteName: text(),
    faviconUrl: text(),
    imageUrl: text(),
    fetchedAt: timestamp({ withTimezone: true }),
    expiresAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check('link_previews_status_check', sql`${t.status} in ('pending', 'ok', 'failed')`),
    index('link_previews_expires_idx').on(t.expiresAt),
  ],
);
