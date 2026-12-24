---
name: Writes to one note are ordered, and no-op saves are dropped
description: Queued writes for the same note replayed concurrently, or lost their place when one was retried; each note has one queue, and a lost request is sent again from its place in it
type: project
category: bug
date: 2026-12-18
updated: 2026-12-23
---
Every write to a note — text, state, items, conversions, uploads — goes through that note's queue (`inOrder` in `lib/note-queue.ts`), and `markDirty` drops a value the server already has.

**Problem/Context:** offline, the outbox held several PATCHes for one note. On reconnect React Query resumed them concurrently and the server applied whichever arrived last, so "last writer wins" became "last arriver wins": an edit could come back reverted. Editors also re-emit unchanged content (a remote merge writing the same HTML back, a programmatic `setContent`), which marked fields dirty and queued stale saves, about two per editor session.
**Why it matters:** silent data loss that only shows under reconnect timing; the e2e flake rate was about 1 in 4 before the fix and 0 in 12 after.
**How to apply:** any new mutation that writes to a note must go through the same queue rather than calling the API directly, in the narrowest lane that is safe (`note`, `items`, one item, `media`). Keep the rule that a field already dirty still replaces its pending value, since typing away and back must win.
**Two more ways the order was lost (2026-12-23):**
- React Query's retry puts the request at the back: a new item's words overtook its creation, got a 404 and were gone. A lost request is now sent again in place after 1, 2 and 4 s (`delivered`), and the queue waits when the server is out of reach.
- A 401 on a queued write is not a refusal. The session ended; the write stays in the outbox for the next sign-in to the same account instead of being rolled back.
**Evidence:** commit 375c0e7 (2026-08-01); `lib/note-queue.ts`, `lib/note-mutation-defaults.test.ts`, `e2e/tests/conversions.spec.ts`; `markDirty` in `apps/web/src/hooks/use-autosave.ts`.
