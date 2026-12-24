---
name: A version belongs to who wrote it, not to who replaced it
description: Version history signed and dated each version with the next edit; what is no edit of the text must not move updated_at or last_edited_by either
type: project
category: bug
date: 2026-12-23
---
A snapshot is taken just before a change, so its author and its time are the note's `last_edited_by` and `updated_at` from before that change.

**Problem/Context:** `snapshotVersion` stamped `created_by` with the person making the next edit and `created_at` with that moment. On a shared note every version carried the wrong name, one step off, and the first edit after a week showed last week's text as written today.
**Why it matters:** with one author it is invisible; with two, the history blames the wrong person.
**How to apply:** pass the author and the time explicitly when the snapshot is of something else (the losing side of a merge is the sender's, now). And because those two columns now mean "who wrote these words, and when", a patch that touches no words (a removed link preview, a note taken out of a Things result) must leave them alone: with Drizzle's `$onUpdate`, set the column to itself in SQL, since writing the JS `Date` back would drop its microseconds ([timestamps](bug-timestamp-microseconds-through-js-date.md)).
**Evidence:** `apps/server/test/integration/notes.test.ts` (versions signed by their writers); `modules/notes/service.ts` (`snapshotVersion`, `patchNoteContent`), 2026-12-23.
