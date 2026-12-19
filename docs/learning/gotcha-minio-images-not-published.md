---
name: MinIO no longer publishes images; tests use Chainguard's build
description: minio/minio on Docker Hub and quay.io no longer pull; cgr.dev/chainguard/minio:latest does, anonymously
type: project
category: gotcha
date: 2026-12-19
---
For an S3-compatible server in tests, pull `cgr.dev/chainguard/minio:latest`; `minio/minio` and `quay.io/minio/minio` are gone.

**Problem/Context:** on 2026-12-19 `docker pull minio/minio:<RELEASE tag>` answers "repository does not exist", and `quay.io/minio/minio` answers 401 for every tag including `latest`; `bitnami/minio` has no manifest either. `cgr.dev/chainguard/minio:latest` pulls without login and reported `RELEASE.2026-12-14T00-10-59Z` (MinIO's upstream source, entrypoint `/usr/bin/minio`, so `server /data` works as usual, health at `/minio/health/ready`). Other S3 servers that had a manifest that day: `rustfs/rustfs`, `chrislusf/seaweedfs`, `dxflrs/garage`, `ghcr.io/versity/versitygw` (not exercised).
**Why it matters:** the S3 tests start a container in `pnpm test` and in CI; a vanished image fails them with a pull error that looks like an OpenKeep bug. Chainguard's free tier only keeps `latest`, so the tag floats and a digest pin can disappear.
**How to apply:** `apps/server/test/s3-server.ts` uses that image by default; override with `OPENKEEP_TEST_S3_IMAGE` (another MinIO build) or `OPENKEEP_TEST_S3_ENDPOINT` (a running server). If the pull breaks, build MinIO from source in a `golang` container or switch the default to another maintained S3 server and re-run `storage-drivers.test.ts`, which pins the contract.
**Evidence:** pulls and a health check run 2026-12-19; `pnpm --filter @openkeep/server test storage-drivers attachments-s3 storage-migrate` green against that image.
