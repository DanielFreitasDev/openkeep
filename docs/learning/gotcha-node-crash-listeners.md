---
name: A process listener for crashes replaces Node's exit-on-crash default
description: Adding an unhandledRejection or uncaughtException listener stops Node from exiting, so a crash reporter has to flush and exit(1) itself
type: project
category: gotcha
date: 2026-12-19
---
Install crash listeners only when reporting is on, and make them flush briefly and `process.exit(1)`.

**Problem/Context:** with no listener, an uncaught exception or an unhandled rejection ends the process with status 1. With `process.on('unhandledRejection', …)` the process carries on in an unknown state, and a report sent with `fetch` right before a normal exit never leaves.

**How to apply:** `installCrashReporting` in `apps/server/src/lib/error-reporting.ts` does nothing for a disabled reporter (default behaviour untouched), logs, captures, waits at most 2 s for the send, then exits 1. It takes the process and `exit` as arguments, so the unit test drives it with a fake.

**Evidence:** unit tests in `error-reporting.test.ts` (`installCrashReporting`), including an endpoint that is down.
