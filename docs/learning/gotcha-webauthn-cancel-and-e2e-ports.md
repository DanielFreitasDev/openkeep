---
name: A cancelled passkey sheet is NotAllowedError, and e2e without the port variables hits another checkout
description: SimpleWebAuthn passes a cancel through as ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY, not ERROR_CEREMONY_ABORTED; Playwright reuses whatever listens on 3000/5173
type: project
category: gotcha
date: 2026-12-19
---
Two traps met while testing passkeys and 2FA end to end.

**Problem/Context:**
- When a person closes the browser's passkey sheet (or it times out), WebAuthn rejects with `NotAllowedError`. `@simplewebauthn/browser` 13 does not map that to `ERROR_CEREMONY_ABORTED` (that is for an `AbortSignal`); it passes it through as `ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY`. Better Auth's passkey client forwards that code, so a UI that only checks `ERROR_CEREMONY_ABORTED`/`AUTH_CANCELLED` shows a real cancel as a generic failure. Chromium's virtual authenticator never cancels, so the e2e stubs `navigator.credentials.create/get` to reject with that exception.
- Running `npx playwright test` from `e2e/` without exporting `OPENKEEP_API_PORT`/`OPENKEEP_WEB_PORT` falls back to 3000/5173, and `reuseExistingServer` silently uses whatever another checkout is serving there — writing test accounts to *its* database.
- Multi-step security flows make more than ten `/api/auth` POSTs a minute; one `X-Forwarded-For` per test is not enough, so `security.spec.ts` changes address between phases.

**Why it matters:** the first shows a scary error for a deliberate choice; the second tests the wrong code against the wrong database and can look like a pass; the third turns into 429s that read as product bugs.

**How to apply:** treat `ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY` from a ceremony as "cancelled or timed out". In a worktree, `set -a; . ./.env.ports.local; set +a` before any Playwright command, whatever the working directory.

**Evidence:** `apps/web/node_modules/@simplewebauthn/browser/esm/helpers/identifyRegistrationError.js` (the `NotAllowedError` branch); `e2e/tests/security.spec.ts` "cancelling a passkey ceremony…". On 2026-12-19 a run from `e2e/` without the variables hit the main checkout's stack on 3000/5173.
