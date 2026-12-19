---
name: Upgrading the pinned dependencies has three traps
description: TipTap bumps leave two ProseMirror copies until `pnpm dedupe`; zod 4.6 requires seconds in ISO date-times; better-auth 1.7 removed the `mcp` plugin from core
type: project
category: gotcha
date: 2026-12-18
---
Bumping the pinned versions to clear `pnpm audit --prod --audit-level high` broke three things that the version numbers do not announce.

**Problem/Context:**
- TipTap 3.29.1 → 3.35.2 left both `prosemirror-model` 1.25.11 and 1.25.13 (and two `prosemirror-transform`) in the lockfile. The editor then throws `RangeError: Can not convert <> to a Fragment (looks like multiple versions of prosemirror-model were loaded)` as soon as an input rule wraps a node (`apps/web/src/lib/tiptap.test.ts`, "builds lists, quotes and rules").
- zod 4.4.3 → 4.6.7 changed `z.iso.datetime()` to require seconds: the generated pattern lost `(?::[0-5]\d…)?`, so `docs/openapi.json` drifts and inputs such as `2026-12-19T08:00Z` are now rejected.
- better-auth 1.7 dropped `mcp` from `better-auth/plugins` (the server fails to boot with "does not provide an export named 'mcp'"). It now lives in `@better-auth/mcp`, built on `@better-auth/oauth-provider`, with different tables and routes.

**Why it matters:** the first two pass `pnpm install` and typecheck and only fail in tests; the third stops the server at boot.

**How to apply:**
- After any TipTap or ProseMirror bump, run `pnpm dedupe` and check `grep -E "^  prosemirror-(model|view|state|transform)@" pnpm-lock.yaml` lists one version each.
- After a zod bump, run `pnpm --filter @openkeep/server test openapi` and read the drift before regenerating it with `UPDATE_OPENAPI=1`.
- better-auth is on 1.7 since 2026-12-19, with that migration (DECISIONS.md, the R01 entry; #40 for the history). Its traps are in [gotcha-better-auth-17-oauth-provider.md](gotcha-better-auth-17-oauth-provider.md).

**Evidence:** run on 2026-12-18 at commit c3ac26d. `pnpm dedupe` removed 12 packages and the TipTap test went from 1 failed to 7 passed. The OpenAPI diff was 114 lines, every one a date-time `pattern`.
