---
name: In the pwa e2e project, the API refuses sign-out (403)
description: The preview build runs on its own port, which the dev API does not trust as an origin for Better Auth's sign-out route; stub the route to test the local half
type: project
category: gotcha
date: 2026-12-19
---
`POST /api/auth/sign-out` from the `pwa` project's origin (the `vite preview` port) answers 403, so the session survives a UI sign-out there and `/login` bounces back to the board. The `chromium` project (the dev server's port, which is `APP_URL`) signs out fine.

**Problem/Context:** the local-first sign-out test in `offline-pwa.spec.ts` saw the board again after "Sign out"; the trace showed the 403 while the local wipe had run.
**Why it matters:** it looks like a broken sign-out, but it is the dev API's origin check, not the app.
**How to apply:** in the `pwa` project, answer the sign-out route yourself (`context.route` that clears the cookies and fulfills 200) when testing what sign-out does locally, or test the server half in the `chromium` project. Clearing the cookies before clicking does not work: the page notices the lost session and leaves the board.
**Evidence:** trace of `offline-pwa.spec.ts` (2026-12-19): `POST /api/auth/sign-out 403`, then `GET /api/auth/get-session 200` with the old session.
