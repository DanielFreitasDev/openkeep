---
name: Writes to one note are ordered, and no-op saves are dropped
description: Queued PATCHes for the same note replayed concurrently, so the server kept whichever arrived last; writes now chain per note
type: project
category: bug
date: 2026-12-18
---
Every write to a note's fields goes through the per-note promise chain (`noteWriteChain`), and `markDirty` drops a value the server already has.

**Problem/Context:** offline, the outbox held several PATCHes for one note. On reconnect React Query resumed them concurrently and the server applied whichever arrived last, so "last writer wins" became "last arriver wins": an edit could come back reverted. Editors also re-emit unchanged content (a remote merge writing the same HTML back, a programmatic `setContent`), which marked fields dirty and queued stale saves, about two per editor session.
**Why it matters:** silent data loss that only shows under reconnect timing; the e2e flake rate was about 1 in 4 before the fix and 0 in 12 after.
**How to apply:** any new mutation that writes note fields must go through the same chain rather than calling the API directly. Keep the rule that a field already dirty still replaces its pending value, since typing away and back must win.
**Evidence:** commit 375c0e7 (2026-08-01). `noteWriteChain` in `apps/web/src/lib/note-mutation-defaults.ts`; `markDirty` in `apps/web/src/hooks/use-autosave.ts`.
