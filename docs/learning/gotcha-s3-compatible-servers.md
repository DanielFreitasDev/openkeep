---
name: AWS SDK v3 defaults and S3-compatible servers
description: Checksum trailers, path-style addressing, endpoint validation and the release-age gate when adding @aws-sdk/client-s3
type: project
category: gotcha
date: 2026-12-19
---
Configure the S3 client for servers that are not AWS: `requestChecksumCalculation`/`responseChecksumValidation: 'WHEN_REQUIRED'`, `forcePathStyle` with a custom endpoint, and a validated `http(s)://` endpoint.

**Problem/Context:** recent SDK v3 releases send CRC32 checksum trailers on every upload by default, which older S3-compatible servers reject or mishandle; a custom endpoint also needs path-style addressing (`http://host/bucket/key`), because virtual-hosted style would need DNS for `bucket.host`. `z.url()` accepts `minio:9000` (scheme `minio:`), so the endpoint needs an explicit `http(s)://` check. The SDK's client takes `requestHandler: { connectionTimeout, requestTimeout }` as a plain object, which is how the repository's "no connection waits forever" rule is met.
**Why it matters:** the failures are server-specific (an upload works on one server and fails on another) and the config mistakes surface only at the first request, not at boot, unless `init()` does a `HeadBucket`.
**How to apply:** keep those settings in `lib/storage-s3.ts`; the boot `HeadBucket` turns a wrong bucket or key into a readable startup error. `pnpm add` of a package released within the last day is refused by the repository's release-age gate and offers to add it to `minimumReleaseAgeExclude`; pick the newest version older than that (3.1190.0 for both `@aws-sdk` packages, 2026-12-14) instead of exempting it. `@aws-sdk/lib-storage` `Upload` is the stream path (multipart, aborts on error); `PutObject` needs a known length, so it is used only for Buffers.
**Evidence:** `apps/server/test/integration/storage-drivers.test.ts` (20 MiB multipart round trip, failed streams leave nothing, 1010-object paged listing, bad bucket/credentials at init) and `config.test.ts` against MinIO `RELEASE.2026-12-14` (2026-12-19). Only that server was exercised; other S3 implementations are untested.
