---
name: Better Auth's Google provider hardcodes Google; tests reroute fetch to a fake
description: The OAuth callback's code exchange always calls oauth2.googleapis.com, so the Google integrations are tested through GOOGLE_TEST_ORIGIN, a fetch rewrite to apps/server/test/fake-google.ts
type: project
category: gotcha
date: 2026-12-19
---
Better Auth 1.7.31's `google` social provider has `accounts.google.com/o/oauth2/v2/auth` and `oauth2.googleapis.com/token` written into `@better-auth/core/dist/social-providers/google.mjs`; there is no option to point them elsewhere.

**Problem/Context:** the Google integrations (Copy to Google Docs, Tasks sync) connect through `linkSocial`, so the code exchange in `/api/auth/callback/google` runs inside Better Auth. A fake Google can only be reached by rewriting `fetch` itself. `GOOGLE_TEST_ORIGIN` (non-production only; `loadConfig` throws in production) makes `buildApp` call `routeGoogleTo()`, which sends requests for Google's hosts to the fake's origin, same path and query. The browser leg is rerouted in e2e with `page.route('https://accounts.google.com/**')` → 302 to the fake.
**Why it matters:** without the seam the integration cannot be tested end to end — not the PKCE exchange, refresh, revocation or Drive/Tasks error mapping.
**How to apply:** use `startFakeGoogle()` from `apps/server/test/fake-google.ts` (integration tests and `e2e/tests/google.spec.ts` share it). The e2e API must boot with `GOOGLE_ENV` from `e2e/tests/google-env.ts`; a reused local server started without it fails `google.spec.ts` in `beforeAll` with that message. Better Auth's redirect flow only decodes the ID token (no signature check), so the fake's ID token is unsigned.
**Evidence:** `apps/server/test/integration/google.test.ts` (26 tests) on 2026-12-19.
