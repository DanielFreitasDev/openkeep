---
name: Keep web merges offline text edits; the Help Center's conflict dialog does not exist there
description: The Help Center documents "Fix conflicting edits" with "Keep selected" / "Keep both", but keep.google.com merges silently; OpenKeep follows what was measured
type: project
category: decision
date: 2026-12-19
---
OpenKeep merges an offline text edit into a note that moved meanwhile (DECISIONS #75) instead of showing a chooser.

**Problem/Context:** the Help Center (article 6102239) describes a "Fix conflicting edits" notification with "Keep selected" and "Keep both". A chooser was about to be built from that text. Measured first on keep.google.com (one note in two tabs, one offline through network emulation): disjoint edits both survived ("version AOKP conflict probe version B"), overlapping rewrites were concatenated with the later-syncing device first ("entirely Aentirely B"), and no notification or dialog appeared — only the "You’re offline…" live announcement.
**Why it matters:** the Help Center is sometimes describing another platform or an older UI; building from it alone would have added a dialog Keep web does not have, and replaced a correct-feeling merge with a question.
**How to apply:** treat Help Center wording as a lead, measure on keep.google.com before building UI, and record "documented, not reproduced" in the MATRIX when they disagree. The merge needs the base *text*, not only its hash: offline writes carry `baseText` next to `base` through the outbox and the draft mirror.
**Evidence:** two private captures of keep.google.com (`conflict.json`, `conflict2.json`); `packages/shared/src/lib/merge-text.test.ts` pins both measured outcomes; `e2e/tests/local-first.spec.ts` replays them with two devices.
