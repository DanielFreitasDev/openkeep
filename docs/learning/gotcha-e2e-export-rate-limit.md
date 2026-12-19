---
name: Repeated local e2e runs trip the export rate limit
description: POST /api/export allows five calls a day per IP, counted in the API process's memory, so the sixth full local e2e run against one dev server gets 429 and the export test times out
type: project
category: gotcha
date: 2026-12-19
---
The export test in `e2e/tests/import-export.spec.ts` fails locally once the suite has run more than five times in a day against the same API dev process. This is not an export bug.

**Problem/Context:**
- Locally, Playwright reuses the running dev servers (`reuseExistingServer: !process.env.CI` in `e2e/playwright.config.ts`).
- Each run calls `POST /api/export` once, from 127.0.0.1, with a fresh user.
- The route allows `{ max: 5, timeWindow: '1 day' }` (`apps/server/src/modules/import-export/routes.ts`). `@fastify/rate-limit` keys that limit by client IP by default and keeps the counts in the process's memory.

**Why it matters:** the failure looks like a broken export job. The dialog still shows "Prepare export" after the click, and the wait for the "Download zip" link times out after 20 s. Only the API log tells the cause: `POST /api/export` answered with `statusCode: 429`.

**How to apply:**
- When that test fails after several local suite runs on the same day, check the API log for a 429 on `/api/export`.
- If it is there, restart the API dev server, which resets the in-memory counts, and rerun.
- Do not raise the limit to make the test pass.
- CI is unaffected: it starts fresh servers on every run.
- `POST /api/import/takeout` (three a day) would trap the same way if an e2e test ever imports a Takeout zip through the API.

**Evidence:** on 2026-12-19 the dev API log showed six `POST /api/export` calls since the process started; the sixth got 429, during the eighth gate's e2e run. After restarting only the API process, the same commit was rerun.
