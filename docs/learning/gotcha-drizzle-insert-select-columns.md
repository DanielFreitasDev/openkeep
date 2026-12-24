---
name: Drizzle: insert … select needs every column, and $onUpdate fires on every update
description: A select that leaves out a column with a default fails at run time only; a column with $onUpdate moves unless it is set to itself
type: project
category: gotcha
date: 2026-12-23
---
- `insert(table).select(query)` needs **all** the table's columns, in the table's order and under their names, defaults included (`createdAt`). TypeScript accepts less, and the route answers 500.
- `$onUpdate` runs for every `update()` that does not set the column. To leave it alone, set it to itself in SQL: ``updatedAt: sql`${notes.updatedAt}` ``. A raw `db.execute(sql`update …`)` does not run it.
- The migrator skips a migration whose journal `when` is older than the last one applied, without a word: two branches that each add one need the later to be generated again after the merge ([regenerating](gotcha-regenerated-migration-dev-db.md)).
**Evidence:** `mergeLabels` in `modules/labels/service.ts` (500 without `createdAt`), `patchNoteContent` in `modules/notes/service.ts` (2026-12-22 and 23); drizzle-orm 0.45.2.
