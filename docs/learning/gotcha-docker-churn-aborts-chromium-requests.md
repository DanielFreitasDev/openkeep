---
name: Starting containers aborts Chromium's requests, so e2e must not share the host with Testcontainers runs
description: On Linux, every container Docker starts or stops changes the host's interfaces; Chromium then aborts in-flight requests with net::ERR_NETWORK_CHANGED, and a local e2e run fails with "Failed to fetch dynamically imported module"
type: project
category: gotcha
date: 2026-12-19
---
A local Playwright run fails in bursts when something else on the machine starts and stops Docker containers at the same time, such as the server's integration tests (Testcontainers), or a second checkout running them.

**Problem/Context:**
- Each container start or stop adds or removes a `veth` interface on the host. Chromium's Linux network-change notifier treats that as a network change.
- Chromium then cancels every request in flight with `net::ERR_NETWORK_CHANGED`.
- In Vite dev the app loads hundreds of modules on start, so a change during that window kills one of them. The router's lazy chunk (`_shell.tsx?tsr-split=component`) then rejects with "Failed to fetch dynamically imported module", and the page shows TanStack's "Something went wrong!" instead of the board.
- Tests fail at their first assertion ("Take a note…" not found) all through the run. Vite logs no server error, and the same tests pass when rerun alone.

**Why it matters:** the failures look like a broken merge or flaky tests. Raising timeouts or adding retries would hide an environmental cause. CI is unaffected: nothing else runs containers there during the e2e job.

**How to apply:**
- Do not run `pnpm test` (integration tests start containers) or anything else that starts containers while a local e2e run is in progress, including in other worktrees.
- When a local run fails this way, check the kernel log for container interfaces around the failure time: `journalctl -k --since … | grep veth`. Then rerun in a quiet window; do not change the tests.
- Concurrent e2e runs in different worktrees are fine as far as ports go: every stub's port follows the worktree's API port (`OPENKEEP_API_PORT`). The AI stub used a fixed 3999 until 2026-12-19, so a second run reused, and then stopped, the first run's stub.

**Evidence:** on 2026-12-19 a full `--project=chromium` run had 12 failures of this kind among 19 while other agents ran integration tests. The kernel log showed container interfaces changing at 12:29:00.9 and 12:42:06.7, just before the logged failures at 12:29:02 and 12:42:07. A controlled experiment loaded the dev app in fresh contexts for 40 s:
- With no containers starting: 34 loads, 0 failed requests.
- With `docker run --rm alpine true` every 2 s: 23 loads, 30 requests failed with `net::ERR_NETWORK_CHANGED` (Vite modules, i18n JSON, pre-bundled deps).

The failed tests passed when rerun alone in a quiet window.
