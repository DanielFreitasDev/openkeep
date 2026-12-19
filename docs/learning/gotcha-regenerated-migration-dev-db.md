---
name: Regenerating an unpublished migration leaves the dev database behind
description: Drizzle records applied migrations by their journal timestamp, so a migration regenerated after it was applied runs again and fails on its first ALTER
type: project
category: gotcha
date: 2026-12-19
---
Deleting a not-yet-committed `drizzle/00NN_*.sql` (and its snapshot and journal entry) to regenerate it with one more column made `pnpm db:migrate` fail with `column "…" already exists` on the dev database.

**Problem/Context:** Drizzle's migrator compares the journal's `when` with `drizzle.__drizzle_migrations.created_at`; the regenerated file has a new `when`, so the old row does not match and the migrator replays the whole file, whose first statement adds a column the earlier version already added. Nothing is wrong with the migration itself; the test databases (fresh from a template) never see this.
**Why it matters:** it looks like a broken migration and invites editing the SQL by hand, which is exactly what must not ship.
**How to apply:** prefer adding the change to the schema before the first `db:migrate`. If the earlier version was applied to *your own* dev database, undo it there (drop what it added, delete its `__drizzle_migrations` row, matched by `created_at`) and migrate again; never do this to a database anyone else uses, and never once the migration is committed (migrations are append-only).
**Evidence:** 2026-12-19, `0033_share-pending-reminder-follow-up` (merged as `0036`) regenerated to add `user_settings.language`; rolled back on `openkeep_wt6` with `DROP INDEX reminders_follow_up_idx`, two `DROP COLUMN`s and `DELETE … WHERE created_at = 1797711699635`, after which `db:migrate` printed "migrations applied".
