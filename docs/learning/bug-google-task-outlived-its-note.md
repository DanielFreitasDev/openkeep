---
name: A sync that mirrors a reminder must hear about the note too
description: Trashing, merging, leaving or restoring a note never told the Google Tasks sync, so tasks of deleted notes stayed in the list
type: project
category: bug
date: 2026-12-23
---
Whatever changes whether a mirrored thing should exist has to queue the sync, not only the routes of the thing itself.

**Problem/Context:** the reminder routes queued `google-tasks-sync` after set, snooze and delete. The job itself knew that a trashed note needs no task, but nothing asked it to look when the note was trashed, merged away, left, or taken from a collaborator, nor when it was restored.
**How to apply:** `googleTasksMirror(...)` has two entries, `reminder(userId, noteId)` and `note(noteId)` (every member's reminder on it); a new route that moves notes in or out of the board calls the second. The job reconciles with the current state, so asking once too often is harmless. "Delete all notes" still does not call it.
**Evidence:** four integration tests in `apps/server/test/integration/google.test.ts` and `google.spec.ts` "deleting a note asks about the task its reminder has in Google Tasks" (2026-12-23).
