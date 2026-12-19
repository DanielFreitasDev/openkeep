---
name: Drizzle's pooled transaction recycled broken connections and leaked slots
description: drizzle-orm 0.45.2 ran BEGIN outside its try and released the client without the error; patched, with an error listener on the checked-out client
type: project
category: bug
date: 2026-12-19
---
`db.transaction()` on a `pg.Pool` could return a hung connection to the pool, lose its slot when `BEGIN` timed out, and crash the process when the connection died mid-transaction. `patches/drizzle-orm@0.45.2.patch` fixes all three.

**Problem/Context:** `node-postgres/session.js` (0.45.2) ran `BEGIN` before its `try`, so a `BEGIN` that hit `query_timeout` never reached `finally { client.release() }`; and it released with no error, so pg-pool kept a client whose timed-out query was still running (`_queryable` stays true after "Query read timeout"). The three cases reproduced against a real Postgres through a TCP proxy that swallows or cuts traffic.
**Why it matters:** with `max: 10`, ten timed-out `BEGIN`s mean no database access until restart, and a recycled hung connection makes the next unrelated request wait on a query that is not its own. Separately, pg emits `error` on a connection that dies mid-transaction; a checked-out pool client has no `error` listener (pg-pool removes its own at checkout), so that is an uncaught exception that kills the process.
**How to apply:**
- Keep the patch registered in `pnpm-workspace.yaml` (`patchedDependencies`) and `patches/` copied before `pnpm install` in the Dockerfile; re-make it (`pnpm patch drizzle-orm@<version>`) on every Drizzle bump, or drop it once upstream releases with the connection on the error path.
- Drizzle wraps driver errors (`DrizzleQueryError: Failed query: begin`, the real error in `.cause`): check `cause` when matching "Query read timeout" or connection errors.
- A Drizzle query is lazy: `const p = db.execute(...)` does nothing until it is awaited or `.then`'d. A test that needs it in flight wraps it in `Promise.resolve(...)`.
- A pool that has a leaked client never finishes `pool.end()`; a test `afterEach` must race it with a timeout so the leak fails its own test instead of hanging the run.
**Evidence:** `apps/server/test/integration/transaction-release.test.ts` (10 tests: stalled `BEGIN`, hang inside the transaction, stalled `COMMIT`, cut network, `pg_terminate_backend`, a waiting caller, repeated failures, and three healthy-path controls). With Drizzle's original `session.js` swapped back in, 5 of the 10 fail (leaked slot or recycled connection) and uncaught `Connection terminated unexpectedly` errors appear; with the patch all 10 pass (2026-12-19).
