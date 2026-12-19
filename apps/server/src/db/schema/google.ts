import { index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { notes } from './notes.js';

/**
 * The Google Tasks task that mirrors one person's reminder on one note, when
 * that person keeps reminders in Google Tasks (`user_settings.google_tasks_sync`).
 * Keyed like `reminders` — one per (note, user) — so a re-sync updates the task
 * it made instead of adding another: the id is what makes the sync idempotent.
 *
 * No tokens live here. The Google grant is Better Auth's `account` row for the
 * `google` provider, with its tokens encrypted at rest (DECISIONS #54).
 */
export const googleTaskLinks = pgTable(
  'google_task_links',
  {
    noteId: uuid()
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** The list the task was created in (`@default`, the person's "My Tasks"). */
    taskListId: text().notNull(),
    taskId: text().notNull(),
    syncedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.noteId, t.userId] }),
    index('google_task_links_user_idx').on(t.userId),
  ],
);
