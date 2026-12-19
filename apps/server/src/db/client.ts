import { drizzle } from 'drizzle-orm/node-postgres';
import pg, { type PoolConfig } from 'pg';
import * as schema from './schema/index.js';

export type Db = ReturnType<typeof createDb>['db'];

/** How long an app query may wait for its reply — far above any legitimate query. */
export const QUERY_TIMEOUT_MS = 60_000;

/**
 * Client-side limits for every pg pool the server opens. node-postgres waits forever by
 * default: if the network drops mid-query, the caller (an API request, a pg-boss worker)
 * hangs with nothing in the log. A server-side `statement_timeout` cannot cover that —
 * the server has no way to report back over a dead connection — so the limits live here.
 * `statement_timeout` is deliberately not sent either: PgBouncer-style poolers reject it
 * as a startup parameter, and self-hosters may sit behind one.
 */
export function poolConfig(
  connectionString: string,
  { max, queryTimeoutMs }: { max: number; queryTimeoutMs: number },
): PoolConfig {
  return {
    connectionString,
    max,
    // Opening a connection, and waiting for a free slot while all `max` are busy.
    connectionTimeoutMillis: 10_000,
    // Waiting for the reply to a query already sent. It rejects the caller but does not
    // cancel the statement on the server. `pool.query` then discards the connection, and
    // the patched Drizzle transaction does the same (patches/drizzle-orm@0.45.2.patch).
    query_timeout: queryTimeoutMs,
    // TCP keepalive probes after 10s idle, so a silently dead connection fails on its
    // own instead of waiting for the OS default of two hours.
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  };
}

/** One shared Pool for Drizzle and pg-boss. */
export function createDb(databaseUrl: string) {
  const pool = new pg.Pool(poolConfig(databaseUrl, { max: 10, queryTimeoutMs: QUERY_TIMEOUT_MS }));
  const db = drizzle({ client: pool, schema, casing: 'snake_case' });
  return { pool, db };
}
