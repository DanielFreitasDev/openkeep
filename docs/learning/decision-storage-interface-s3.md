---
name: Attachments sit behind a Storage interface; S3 is a driver
description: Why the bucket stays private, scratch zips stay local, uploads still buffer, and how the migration proves its copies
type: project
category: decision
date: 2026-12-19
---
`lib/storage.ts` is an interface with `DiskStorage` (default) and `S3Storage`; the app never sees a bucket URL. Full rationale: DECISIONS #45.

**Problem/Context:** roadmap R19 asked for S3/MinIO attachments without changing behavior, authorization or caching, and for a way to move existing files.
**Why it matters:** every attachment path (uploads, thumbnails, public links, copy, export, purge, reconcile, backup) depends on it; a driver-specific shortcut (a pre-signed URL, a `pathFor` in a service) would split authorization or break one driver.
**How to apply:**
- New code that touches attachment bytes uses `storage.write/open/stat/copy/remove/list`; never a filesystem path. Only the `exports` scratch area has a local path (`scratchPath`).
- Writes must stay atomic (disk `.part` + rename; S3 completes on upload end): the resumable migration relies on "present with the right size means complete".
- Upload routes buffer the file (signature check, sharp); everything else streams. Do not add an in-memory read of a stored object.
- `OPENKEEP_TEST_STORAGE=s3 pnpm test` runs the whole integration suite on a bucket; the disk-only mtime test (`reconciles disk vs rows`) fails there by design.
**Evidence:** 2026-12-19: the full server suite (459 tests on the S3 driver, 1 disk-only failure) and the new `storage-drivers`, `attachments-s3`, `storage-migrate` files against MinIO `RELEASE.2026-12-14`.
