---
name: The browser suite runs on CI at about three seconds a test
description: 416 tests took 22.4 of the e2e job's 30 minutes, so 555 no longer fit; the job is split in three with --shard
type: project
category: perf
date: 2026-12-23
---
On CI the browser suite has one worker and needs about 3.2 s a test. One job therefore holds some 500 tests in its 30 minutes, and a job that runs out of time fails like any other: no release and no deploy.

**Problem/Context:** on 2026-12-22 the `e2e` job of `main` ran 416 tests in 22.4 minutes, plus one of setup. The next package brought the suite to 555, which would have taken about 30. `.github/workflows/ci.yml` now gives each of three machines a third of the files (`--shard=n/3`).
**How to apply:** before a push that adds many specs, count them (`pnpm test:e2e --list`) and compare a shard's share with the job's limit. When a shard takes 20 minutes, add a shard rather than minutes. A shard runs whole files in the order of the whole suite, so a spec must not rely on one before it.
**Evidence:** `Running 416 tests using 1 worker` and `415 passed (22.4m)` in the CI run of `d2a6f24`; `--list` gives 187, 183 and 185 tests for the three shards.
