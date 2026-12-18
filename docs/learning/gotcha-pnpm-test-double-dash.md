---
name: pnpm test -- <pattern> runs the whole suite
description: With pnpm 11, a `--` before a Vitest pattern is forwarded to the script and the pattern stops filtering; pass the pattern without `--`
type: project
category: gotcha
date: 2026-12-18
---
`pnpm --filter <pkg> test <pattern>` runs only the matching test files; `pnpm --filter <pkg> test -- <pattern>` silently runs everything.

**Problem/Context:** pnpm 11.17.0 forwards a literal `--` to the package script, so `vitest run` (4.1.10) receives `-- client.test` and does not treat the pattern as a filter. The command still exits 0, so the mistake looks like a slow but successful targeted run. The old `CLAUDE.md` documented the `--` form.
**Why it matters:** a "single test" loop costs the whole suite (the server's runs unit and integration projects and starts Testcontainers), and a run that was meant to regenerate one artifact touches far more than intended.
**How to apply:** in every workspace, put the pattern straight after `test`: `pnpm --filter @openkeep/server test client.test`, `UPDATE_OPENAPI=1 pnpm --filter @openkeep/server test openapi`. For a specific Vitest project, use `pnpm --filter @openkeep/server exec vitest run --project unit <path>`.
**Evidence:** run on 2026-12-18: `pnpm --filter @openkeep/server test -- client.test` → 38 files, 419 tests; `pnpm --filter @openkeep/server test client.test` → 1 file, 3 tests.
