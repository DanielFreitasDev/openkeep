---
name: Running a production build locally (and the e2e suite with port 3000 taken)
description: Restart the server after every web rebuild, use localhost, pin the locale in ad-hoc scripts, and work around a busy port 3000 without editing tracked config
type: project
category: gotcha
date: 2026-12-18
---
To see what users get (strict CSP, service worker, precached shell), run the server itself in production mode over `apps/web/dist`, and mind four traps.

**Problem/Context:** the dev stack hides production-only behavior, and its ports are fixed: the Vite proxy (`apps/web/vite.config.ts`) and the Playwright `webServer` entries (`e2e/playwright.config.ts`) assume the API on :3000, Vite on :5173 and `vite preview` on :4173. Another local app on :3000 (seen: a Rails server) makes `pnpm dev` and `pnpm test:e2e` fail.
**Why it matters:** each trap below cost a debugging round on 2026-12-18, and each looks like an app bug.
**How to apply:**
- Production run: `pnpm --filter @openkeep/web build`, then from `apps/server`: `NODE_ENV=production PORT=3100 APP_URL=http://localhost:3100 pnpm exec tsx src/index.ts` (dev database up and migrated).
- **Restart the server after every web rebuild.** `registerSpa` uses `@fastify/static` with `wildcard: false`, which registers one route per file present at boot; the new hashed assets fall through to the SPA fallback, so the page loads blank with "MIME type text/html" errors.
- **Use `localhost`, not `127.0.0.1`:** the origin check compares against `APP_URL` and rejects the WebSocket upgrade from another origin.
- **Pin the locale in ad-hoc Playwright scripts** (`locale: 'en-US'`): the app follows `navigator.language`, so on a Portuguese machine the UI renders in pt-BR and English selectors time out. The e2e config already pins it.
- Browsers must match the installed `@playwright/test`: run `pnpm --filter @openkeep/e2e exec playwright install chromium firefox webkit`; newer cached revisions do not count.
- **E2E with :3000 busy**, without touching tracked files: start the API with `PORT=3100`; start Vite and `vite preview` with a throwaway config that `mergeConfig`s the real one and points `server.proxy` and `preview.proxy` `/api` at :3100; run Playwright with a throwaway config that spreads the real one and sets `webServer: undefined`. Delete both files afterwards.
**Evidence:** all of the above observed and fixed on 2026-12-18 while auditing the UI and recording the README media; `wildcard: false` in `apps/server/src/plugins/static.ts`; the full e2e suite ran with the :3100 workaround on the same day.
