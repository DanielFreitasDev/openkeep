---
name: The service worker must not answer /api navigations, nor keep errors
description: The precached app-shell fallback answered OAuth callbacks and downloads with "Not Found", and a cacheWillUpdate of our own made Workbox keep 401s and 500s as pictures for a month
type: project
category: gotcha
date: 2026-12-18
updated: 2026-12-23
---
The service worker's navigation fallback excludes `/api/` (`denylist: [/^\/api\//]` in `apps/web/src/sw.ts`); any new top-level server-rendered or redirect path outside `/api/` needs the same treatment.

**Problem/Context:** the fallback served `index.html` for every top-level navigation, including the OAuth callback redirect, export downloads and attachments opened in a new tab. The router has no such routes, so it rendered "Not Found". Social sign-in failed only for clients the worker controlled, while the server was healthy.
**Why it matters:** the failure depends on whether a service worker controls the page, so it does not reproduce in a fresh dev tab.
**How to apply:** test such flows with a client the service worker controls (the `pwa` e2e project, or a production build).
**It must not keep errors either (2026-12-23):** Workbox only stores a 200, until a plugin brings its own `cacheWillUpdate`: that one then decides alone. Ours, written to keep protected notes off the disk, let every other answer in, so a picture asked for just after the session ran out was stored as that 401 and shown broken for thirty days. `mayBeKept` in `lib/kept-responses.ts` asks for the 200 too, and the new worker clears what the old one kept.
**Evidence:** commit 5463fce (2026-07-30). `NavigationRoute` with the denylist in `apps/web/src/sw.ts`; `lib/kept-responses.test.ts`.
