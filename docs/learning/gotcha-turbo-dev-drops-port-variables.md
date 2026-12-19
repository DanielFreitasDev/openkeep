---
name: `turbo run dev` drops the checkout's port variables
description: Turbo's strict environment mode does not pass OPENKEEP_WEB_PORT / OPENKEEP_API_PORT to the tasks, so a second checkout's Vite starts on 5173 (or dies because it is taken)
type: project
category: gotcha
date: 2026-12-19
---
In a second checkout with its own ports (`.env.ports.local`), `pnpm exec turbo run dev` started Vite on the default 5173 even with `OPENKEEP_WEB_PORT` exported, and failed with "Port 5173 is already in use" because the main checkout held it.

**Problem/Context:** Turbo 2 runs tasks in strict environment mode: only variables declared in `turbo.json` (`env`, `passThroughEnv`, `globalPassThroughEnv`) reach the task. `turbo.json` declares none, so `apps/web/vite.config.ts` reads `OPENKEEP_WEB_PORT` as unset and falls back to 5173 (the API reads its `PORT` from `.env`, so it looked fine). `pnpm dev` at the root goes through the same Turbo.
**Why it matters:** the web server either collides with another checkout or, worse, a Playwright run with `reuseExistingServer` talks to the other checkout's stack and database.
**How to apply:** start a non-default checkout's stack with `set -a; . ./.env.ports.local; set +a; pnpm exec turbo run dev --env-mode=loose --filter=@openkeep/web --filter=@openkeep/server`, or run each workspace's `dev` with `pnpm --filter`. Check `curl localhost:$OPENKEEP_WEB_PORT` before running e2e.
**Evidence:** 2026-12-19, worktree `openkeep-wt/hcgaps`: the strict run logged `Error: Port 5173 is already in use`; with `--env-mode=loose` Vite answered on 5233 and the API on 3060.
