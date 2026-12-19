---
name: Adding smtp-server and mailparser has three traps
description: pnpm silently whitelists brand-new releases past minimumReleaseAge, smtp-server offers STARTTLS with a publicly known private key, and the two ship their own types
type: project
category: gotcha
date: 2026-12-19
---
Adding the note-by-email receiver (`smtp-server`, `mailparser`) went wrong in three ways that no error message announces.

**Problem/Context:**
- `pnpm add smtp-server@3.22.1 mailparser@3.15.6` (the newest releases, published hours earlier) succeeded and **rewrote `pnpm-workspace.yaml`** with a `minimumReleaseAgeExclude` list naming those two packages plus two of their transitive dependencies. That exempts them from the supply-chain age gate and is easy to commit by accident. Installing the previous releases (`smtp-server@3.22.0`, `mailparser@3.15.5`, each days old) passed the gate with no exclusion, and pnpm picked mature transitive versions on its own.
- `smtp-server` advertises STARTTLS by default using a built-in certificate whose private key is published in its source, and prints a console warning. Passing no `key`/`cert` is therefore not "TLS off". `disabledCommands: ['AUTH', 'STARTTLS']` turns it off (and silences the warning); with the operator's own PEM files STARTTLS stays on.
- `smtp-server` 3.22 and `mailparser` 3.15 are TypeScript packages that bundle their own declarations; `@types/smtp-server` and `@types/mailparser` are stubs ("provides its own type definitions") and must not be added. `simpleParser` also rewrites `cid:` images into base64 `data:` URLs unless `keepCidLinks: true`.

**Why it matters:** the first loosens a supply-chain control without a visible diff in `package.json`; the second would put a known-compromised certificate behind a public port 25.

**How to apply:**
- After any `pnpm add`, run `git diff pnpm-workspace.yaml`. If it gained `minimumReleaseAgeExclude`, revert it and pin an older release instead.
- Keep the STARTTLS switch tied to configured certificate files (`apps/server/src/modules/inbound-email/smtp.ts`), and keep the integration test that checks the EHLO reply offers neither STARTTLS nor AUTH.

**Evidence:** run on 2026-12-19 in `apps/server`. The first `pnpm add` added four `minimumReleaseAgeExclude` entries; the second, with the older versions, printed "Lockfile passes supply-chain policies" and left the file untouched. The EHLO assertion lives in `test/integration/inbound-email.test.ts`.
