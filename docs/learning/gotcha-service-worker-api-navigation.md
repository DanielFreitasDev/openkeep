---
name: The service worker must not answer /api navigations
description: The precached app-shell fallback answered OAuth callbacks, export downloads and attachments opened in a new tab with "Not Found"
type: project
category: gotcha
date: 2026-12-18
---
The service worker's navigation fallback excludes `/api/` (`denylist: [/^\/api\//]` in `apps/web/src/sw.ts`); any new top-level server-rendered or redirect path outside `/api/` needs the same treatment.

**Problem/Context:** the fallback served `index.html` for every top-level navigation, including the OAuth callback redirect, export downloads and attachments opened in a new tab. The router has no such routes, so it rendered "Not Found". Social sign-in failed only for clients the worker controlled, while the server was healthy.
**Why it matters:** the failure depends on whether a service worker controls the page, so it does not reproduce in a fresh dev tab.
**How to apply:** test such flows with a client the service worker controls (the `pwa` e2e project, or a production build).
**Evidence:** commit 5463fce (2026-07-30). `NavigationRoute` with the denylist in `apps/web/src/sw.ts`.
