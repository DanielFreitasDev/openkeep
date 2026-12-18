---
name: Imports keep their timestamps, and sharp must tolerate phone JPEGs
description: $onUpdate overwrote imported edit dates on any later write; sharp's default failOn rejected real Takeout JPEGs
type: project
category: gotcha
date: 2026-12-18
---
Import paths pass `touchNote: false` when attaching files, and every sharp call uses `failOn: 'none'`.

**Problem/Context:** `notes.updatedAt` has `$onUpdate`, so any write to the note, such as touching `lastEditedBy` after an attachment is ingested, replaces the imported edit date with "now". Separately, libvips at sharp's default `failOn: 'warning'` rejects slightly malformed JPEGs that phone cameras and Google Takeout produce routinely; a real archive (899 notes, 57 attachments) silently lost one attachment.
**Why it matters:** both failures are silent and only show on real-world archives, not on test fixtures.
**How to apply:** importers opt out of the touch; with `failOn: 'none'` the re-encode still acts as a "must decode" check without rejecting recoverable files.
**Evidence:** commit dc5f503 (2026-07-29). The `touchNote` option and `failOn: 'none'` in `apps/server/src/modules/attachments/service.ts`.
