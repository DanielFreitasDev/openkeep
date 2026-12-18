---
name: Client-side limits on every database pool
description: Every pg pool gets connect, read and keepalive limits from poolConfig(); statement_timeout is deliberately not sent
type: project
category: decision
date: 2026-12-18
---
Every `pg.Pool` the server opens is built by `poolConfig()` in `apps/server/src/db/client.ts`: a 10 s connect limit, a read limit (`query_timeout`: 60 s for the app, 30 min for migrations) and TCP keepalive after 10 s idle.

**Problem/Context:** node-postgres (`pg` 8.22.0) defaults to no connect timeout, no read timeout and no keepalive. If the network drops mid-query, the caller waits forever, with nothing in the log. Before this change both pools (`createDb` and the migration runner) used those defaults.
**Why it matters:** one hung connection can freeze an API request or a pg-boss worker indefinitely, and a server-side `statement_timeout` cannot help, because the server has no way to report back over a dead connection.
**How to apply:**
- Build any new pool with `poolConfig()`; the unit test `apps/server/src/db/client.test.ts` pins the limits.
- `statement_timeout` is not set on purpose: PgBouncer-style poolers reject it as a startup parameter, and self-hosters may sit behind one.
- `query_timeout` stops the client from waiting but does not cancel the statement on the server.
- After a timeout, `pool.query()` releases the client with the error and pg-pool destroys it. A Drizzle transaction releases its client **without** the error, so a stuck connection returns to the pool; worse, Drizzle (0.45.2, `node-postgres/session.js`) runs `BEGIN` outside its `try`, so a `BEGIN` that times out never releases the client and that slot is lost until restart. Fixing that means patching Drizzle (release with the error, `BEGIN` inside the `try`); it is on the roadmap. It is still strictly better than before, when the same case hung forever.
- Statements that time out keep running on the server, so a busy instance can briefly hold more than `max` connections. Without a pooler, `ALTER ROLE openkeep SET statement_timeout = '60s'` bounds them server-side; it applies to migrations too, so lift it for an upgrade with a long migration.
- Migrations get 30 min. Hitting it fails the boot loudly; the server finishes the statement, and because Drizzle applies the pending batch in one transaction (`pg-core/dialect.js` `migrate`), the batch then rolls back.
**Evidence:** `pg/lib/client.js` (8.22.0): `query_timeout` rejects with "Query read timeout" and only unqueues the query; `pg-pool/index.js` (3.14.0): `release(err)` calls `_remove`. `apps/server/src/db/client.test.ts` pins the limits and proves a pool gives up on a server that accepts the connection but never answers; removing `connectionTimeoutMillis` makes all three tests fail (mutation check, 2026-12-18). The full server suite (419 tests) passes on the new config. The transaction caveat came from an independent review the same day.
