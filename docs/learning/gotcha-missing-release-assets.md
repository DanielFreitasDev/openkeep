---
name: GitHub release assets can be skipped
description: Verify required Android and Web files in the prepare step before pushing the version commit.
type: project
category: gotcha
date: 2026-12-20
---
Check every required release file before semantic-release creates its tag.

**Problem/Context**
The locked `@semantic-release/github` 12.0.9 plugin creates a draft for assets, then uploads files in parallel. Its `lib/publish.js` logs and skips missing or non-file paths. A missing local asset can therefore leave a published release incomplete even when the upload requests succeed.

**Why it matters**
A published tag without an APK would break the stable Android download link. A normal rerun can find no releasable commits after the tag exists.

**How to apply**
Keep the checks in `scripts/android-release.mjs` aligned with `.releaserc.json` and the recovery script. Preserve existing attachments by comparing SHA-256 digests before resuming an interrupted draft.

**Evidence**
In commit 6a4ee2b, `node --test scripts/android-release.test.mjs` covers a missing APK against a local Git remote and a partial draft using a simulated GitHub CLI.
