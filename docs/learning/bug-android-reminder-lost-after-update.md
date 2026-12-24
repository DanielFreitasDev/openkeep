---
name: The first reminder after an update did not ring
description: the time since when the app knows an account was noted in the middle of the first check, so a reminder that was due right then counted as older than the account
type: project
category: bug
date: 2026-12-24
---
The app stays silent about reminders that were due before it knew their account. Since when it knows one is kept in the preferences of the account, and was noted when somebody first asked for it.

**Problem/Context:** after an update from 1.61 nobody had asked yet. The first to ask was the check that the first reminder set off, so that reminder was older than the answer and did not ring.

**Fix:** `Alarms.check` asks before it looks at any reminder.

**How to apply:** a value that begins with the first question must be asked for before anything depends on it. A new version finds none of its own state on the device, which no test with a fresh install shows. Install over the published version, as in `apps/android/docs/TESTING.md`.

**Evidence:** found by the update test. `AlarmTest` takes the value away first and fails without the fix.
