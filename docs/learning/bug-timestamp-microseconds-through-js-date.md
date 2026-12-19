---
name: A Postgres timestamp read into a JS Date loses its microseconds
description: Storing a note's updated_at back after a round trip through Date made every note look newer than its embedding, so the sweep and ai:reindex never finished
type: project
category: bug
date: 2026-12-19
---
Compare a `timestamptz` that went through a JS `Date` at millisecond precision: `date_trunc('milliseconds', notes.updated_at) > note_embeddings.note_updated_at`.

**Problem/Context:** the embedding indexer stores the note's `updated_at` it read (`note_updated_at`) and the sweep re-embeds notes whose `updated_at` moved past it. Postgres keeps microseconds; node-postgres hands back a `Date`, which keeps milliseconds. The stored stamp was always a little older than the note's own, so every note stayed "stale".

**Why it matters:** `ai:reindex` looped forever ("unchanged" counting into the tens of thousands), and the 10-minute sweep would have re-read the same 200 notes every run. No provider call was wasted (the content hash matched), so nothing looked broken except the loop.

**How to apply:** any column that copies a timestamp read through Drizzle/pg and is later compared with the original needs the comparison truncated to milliseconds, or the value copied in SQL (`SELECT … updated_at`) instead of through JS.

**Evidence:** `apps/server/test/integration/ai.test.ts` — "indexes on opt-in…" asserts a second sweep finds no work; it fails with the untruncated comparison (`modules/ai/indexing.ts`, `staleNoteIds`).
