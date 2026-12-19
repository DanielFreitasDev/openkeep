---
name: A Playwright file filter is matched against the absolute path
description: `playwright test google` in a checkout under openkeep-wt/google ran every spec, because the worktree's directory name matched
type: project
category: gotcha
date: 2026-12-19
---
`playwright test <filter>` treats the filter as a regular expression over each spec's **absolute** path, not its file name.

**Problem/Context:** in the worktree `/…/openkeep-wt/google`, `pnpm --filter @openkeep/e2e exec playwright test google` matched every spec (the directory name contains "google") and ran the whole suite instead of `google.spec.ts`.
**Why it matters:** a targeted run silently becomes a 20-minute full run that also writes to the dev database.
**How to apply:** pass a filter that only the file name can match, e.g. `tests/google.spec.ts` or `google\.spec`.
**Evidence:** run on 2026-12-19: `test-results/` filled with `labels-search-*` folders during a run meant for `google.spec.ts`.
