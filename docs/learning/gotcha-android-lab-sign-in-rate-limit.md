---
name: The Android lab suite exceeds the API's 10 sign-ins a minute
description: SyncTest fails with HTTP 429 when it runs right after the other instrumented tests; run it in its own window
type: project
category: gotcha
date: 2026-12-22
---
The lab's instrumented tests sign in against a real OpenKeep API, which limits auth routes to 10 requests a minute per address (in memory, `src/plugins/auth.ts`).

**Problem/Context:** with the browser sign-in and session tests added, a single `am instrument` run made more than 10 sign-ins a minute and four SyncTest cases failed with `ApiFailure: HTTP 429`; restarting the server alone did not help because the suite itself exceeds the budget.

**Fix:** `apps/android/scripts/test-lab.sh` runs every class but SyncTest, waits 65 s, then runs SyncTest, and requires both runs to report OK.

**How to apply:** when adding lab tests that sign in, count sign-ins per minute or reuse a session; restart the lab server before a run if earlier manual sign-ins used the budget.

**Evidence:** 2026-12-22, 12 + 5 tests OK with the split, 4 failures without it.
