---
name: An admin address counts only once it is proven
description: ADMIN_EMAILS plus (email_verified or created before the migration-recorded cutoff); a provider or the admin:verify-email CLI proves an address
type: project
category: decision
date: 2026-12-19
---
An account administers the instance only when `ADMIN_EMAILS` lists its address **and** either `user.email_verified` is true or the account predates `instance_settings.admin_proof_cutoff` (`isAdmin` in `apps/server/src/modules/admin/service.ts`, DECISIONS #68).

**Problem/Context:** the check used to compare the email alone. OpenKeep never mails a verification link, so whoever registered a listed address first (say the second admin, not yet signed up) owned the panel, and the closed-sign-up bypass let them in even on a closed instance.
**Why it matters:** the panel deletes accounts and closes sign-up; "no request can promote anyone" (DECISIONS #32) was false.
**How to apply:**
- A provider that vouches for the address (Google, GitHub, OIDC `email_verified`) proves it at the first sign-in; the closed-door bypass in `databaseHooks.user.create.before` accepts only those.
- A password account is proven from the shell: `pnpm --filter @openkeep/server admin:verify-email --email <addr>` (or `node dist/admin-verify-email.js`), password on stdin. It checks the account's own password so a squatter's account cannot be the one promoted.
- The cutoff is written once by migration `0033_admin-proof-cutoff.sql` (`now()`, never moved by a re-run): accounts that existed at upgrade time are grandfathered, so the change is not breaking; on a fresh install it predates every account.
- Admin status is read from the database per request (`isAdminUser`), not from the 5-minute session cookie cache, so a shell verification counts at once.
- Tests that need an admin use `signUpAdmin()` in `admin.test.ts` (sign up, `verifyAccountEmail`, sign in again).
- The boot log warns for every listed address whose account is still unproven (`unverifiedAdminAccounts`).
**Evidence:** `admin.test.ts` › "counts an admin address only once the address is proven", "turns an unproven admin address away from a closed instance like anyone else"; `oidc.test.ts` › "OIDC and ADMIN_EMAILS". All failed against the email-only rule (2026-12-19). `admin.test.ts` › "the upgrade that brought the proof rule" runs the migration's cutoff statement over a pre-upgrade instance.
