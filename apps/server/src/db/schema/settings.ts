import type { SavedSearch } from '@openkeep/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.js';

// Inlined as a literal (sql.raw) — parameters are illegal in CHECK constraints.
const TIME_RE = sql.raw(`'^([01][0-9]|2[0-3]):[0-5][0-9]$'`);

/**
 * Keep's Settings dialog toggles + reminder default times + client prefs.
 * Seeded by the Better Auth user-create hook (with a defensive upsert on read).
 */
export const userSettings = pgTable(
  'user_settings',
  {
    userId: text()
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Add new items to the bottom (Keep default: on). */
    addItemsToBottom: boolean().notNull().default(true),
    /** Move checked items to bottom of list (Keep default: on). */
    moveCheckedToBottom: boolean().notNull().default(true),
    /** Display rich link previews (Keep default: on). */
    richLinkPreviews: boolean().notNull().default(true),
    /** Enable sharing — off blocks inbound shares to this user. */
    sharingEnabled: boolean().notNull().default(true),
    /** Reminder defaults, HH:MM local time. */
    reminderMorning: text().notNull().default('08:00'),
    reminderAfternoon: text().notNull().default('13:00'),
    reminderEvening: text().notNull().default('18:00'),
    /** IANA timezone for reminder expansion; null = ask client/UTC. */
    timezone: text(),
    /**
     * The interface language this account's browser last used (`en`, `pt-BR`,
     * `es`), mirrored so mail the server sends on the person's behalf — the
     * "Note shared with you" message — is in their language. Null = English.
     */
    language: text(),
    /** grid | list — mirrored from the client so it roams across devices. */
    viewMode: text().notNull().default('grid'),
    /** Grid order: manual (the fractional position) or a client-side view of it. */
    noteSort: text().notNull().default('manual'),
    /**
     * Saved searches, as sidebar shortcuts: `{id, name, q, collaborator?}`.
     * A document rather than a table because the whole list is read and written
     * as one — it travels inside the settings DTO the client already holds.
     */
    savedSearches: jsonb().$type<SavedSearch[]>().notNull().default(sql`'[]'::jsonb`),
    /**
     * OpenKeep's own features (markdown, sub-labels, templates, sort, merge…)
     * change Keep's menus and flows, so they stay out of the default
     * experience until the person turns this on (account menu, reversible).
     */
    openkeepExtras: boolean().notNull().default(false),
    /**
     * Lets this account's browser send crash reports to the instance's
     * error-reporting endpoint, when the operator configured one. On unless
     * the person opts out; moot on an instance without an endpoint.
     */
    errorReports: boolean().notNull().default(true),
    /**
     * Keep's one-time tips this account has dismissed (the dark-theme card,
     * the list-indent band). Ids rather than booleans, so a new tip is a new
     * id and not a new column.
     */
    dismissedTips: text().array().notNull().default(sql`'{}'::text[]`),
    /**
     * The account agreed to send note text to the instance's AI provider
     * (semantic search, label suggestions, summaries, drafted lists). Off by
     * default, and nothing of this account's leaves the server while it is.
     */
    aiEnabled: boolean().notNull().default(false),
    /**
     * Accessibility: lay the page out below 440px of width instead of Keep's
     * fixed 440px page, which a narrower window cuts at its edge (WCAG 1.4.10
     * reflow). Off by default, which is Keep's behaviour; available with extras
     * on or off.
     */
    reflowNarrow: boolean().notNull().default(false),
    /**
     * scrypt hash of the optional PIN that unlocks protected notes, as a
     * shortcut for retyping the account password. Null = no PIN. Never part of
     * the settings DTO — setting or clearing it goes through /api/protection,
     * which asks for the password first.
     */
    notePinHash: text(),
    /**
     * Secret in the iCalendar feed URL. Null = no feed; rotating it revokes
     * every subscription at once. Not part of the settings DTO — a bearer
     * secret has no business in a body the client can PATCH.
     */
    calendarToken: text().unique(),
    /**
     * Secret in this account's note-by-email address (`notes+<token>@domain`).
     * Null = the address is off; rotating it retires the old one at once. Like
     * the calendar token it is stored in the clear because the address has to
     * stay copyable, and it never travels in the settings DTO.
     */
    inboundEmailToken: text().unique(),
    /**
     * Lowercased From addresses allowed to create notes through that address.
     * Seeded with the account's own email when the address is first turned on;
     * empty means nobody is accepted.
     */
    inboundEmailSenders: text().array().notNull().default(sql`'{}'::text[]`),
    /**
     * Keep this account's reminders as tasks in Google Tasks (Keep's own
     * behaviour). Off by default, and only turned on through
     * /api/integrations/google/tasks-sync, which checks the grant first — so
     * it is not part of the PATCH-able settings DTO.
     */
    googleTasksSync: boolean().notNull().default(false),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check('user_settings_view_mode_check', sql`${t.viewMode} in ('grid', 'list')`),
    check(
      'user_settings_note_sort_check',
      sql`${t.noteSort} in ('manual', 'edited', 'created', 'title')`,
    ),
    check(
      'user_settings_times_check',
      sql`${t.reminderMorning} ~ ${TIME_RE} and ${t.reminderAfternoon} ~ ${TIME_RE} and ${t.reminderEvening} ~ ${TIME_RE}`,
    ),
  ],
);
