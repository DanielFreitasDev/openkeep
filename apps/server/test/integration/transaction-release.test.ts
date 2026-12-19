import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { poolConfig } from '../../src/db/client.js';
import { TcpProxy } from '../tcp-proxy.js';

/**
 * Drizzle's node-postgres transaction used to hand its client back WITHOUT the error
 * and to run BEGIN outside its `try`, so a connection that hung or died mid-transaction
 * could go back to the pool, and a BEGIN that timed out lost its slot for good. The
 * repo patches drizzle-orm (patches/drizzle-orm@0.45.2.patch); these tests break real
 * connections through a TCP proxy and watch the pool.
 */
const QUERY_TIMEOUT_MS = 1_000;

const url = new URL(inject('adminDbUrl'));
let proxy: TcpProxy;
let pool: pg.Pool;
let db: ReturnType<typeof drizzle>;

/** Drizzle wraps driver errors ("Failed query: …"); the driver's own message is the cause. */
function hasCause(pattern: RegExp) {
  return (error: unknown) => {
    for (let e = error as Error | undefined, depth = 0; e && depth < 5; e = e.cause as Error) {
      if (pattern.test(e.message)) return true;
      depth++;
    }
    return false;
  };
}

function counts() {
  return {
    total: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
  };
}

/** Pool bookkeeping settles a tick after a release; poll instead of sleeping. */
async function settled(want: { total: number; idle: number; waiting: number }) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (JSON.stringify(counts()) === JSON.stringify(want)) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  expect(counts()).toEqual(want);
}

beforeAll(async () => {
  proxy = await TcpProxy.start(url.hostname, Number(url.port));
});

afterAll(async () => {
  await proxy.close();
});

beforeEach(async () => {
  const proxied = new URL(url);
  proxied.hostname = '127.0.0.1';
  proxied.port = String(proxy.port);
  // One slot only: a leaked connection is then visible as a query that never gets one.
  pool = new pg.Pool({
    ...poolConfig(proxied.toString(), { max: 1, queryTimeoutMs: QUERY_TIMEOUT_MS }),
    // The default 10 s would make a leaked slot take 10 s to show; 3 s is plenty here.
    connectionTimeoutMillis: 3_000,
  });
  // pg emits 'error' on an idle client whose socket died; the app logs it, a test ignores it.
  pool.on('error', () => {});
  db = drizzle({ client: pool });
  // Warm up: the pool now holds one healthy idle connection.
  await db.execute(sql`select 1`);
  await settled({ total: 1, idle: 1, waiting: 0 });
});

afterEach(async () => {
  // pool.end() waits for checked-out clients: a leaked one must fail its own test, not hang the run.
  await Promise.race([pool.end().catch(() => {}), new Promise((r) => setTimeout(r, 1_000))]);
});

describe('a Drizzle transaction never keeps a broken connection', () => {
  it('commits and returns a healthy connection to the pool', async () => {
    const pid = await db.transaction(async (tx) => {
      const res = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      return res.rows[0]?.pid;
    });
    expect(pid).toBeTypeOf('number');
    await settled({ total: 1, idle: 1, waiting: 0 });
    // The very same connection serves the next call: nothing was needlessly destroyed.
    const again = await db.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    expect(again.rows[0]?.pid).toBe(pid);
  });

  it('keeps the connection when the callback throws an ordinary error', async () => {
    const pid = (await db.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`)).rows[0]
      ?.pid;
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`select 1`);
        throw new Error('business rule');
      }),
    ).rejects.toThrow('business rule');
    await settled({ total: 1, idle: 1, waiting: 0 });
    const again = await db.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    expect(again.rows[0]?.pid).toBe(pid);
  });

  it('keeps the connection after a SQL error that aborts the transaction', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`select * from table_that_does_not_exist`);
      }),
    ).rejects.toThrow(/table_that_does_not_exist/);
    await settled({ total: 1, idle: 1, waiting: 0 });
    await expect(db.execute(sql`select 1 as ok`)).resolves.toBeDefined();
  });

  it('frees the slot when BEGIN itself times out', async () => {
    const stuckPid = (await db.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`))
      .rows[0]?.pid;
    proxy.stall(); // the pooled connection is now a black hole
    const started = Date.now();
    // A query queued behind the transaction waits for the one slot.
    const tx = db.transaction(async () => 'unreachable');
    await expect(tx).rejects.toSatisfy(hasCause(/Query read timeout/));
    expect(Date.now() - started).toBeLessThan(QUERY_TIMEOUT_MS + 2_000);

    // The dead connection is destroyed, not parked: the pool is empty and healthy again...
    await settled({ total: 0, idle: 0, waiting: 0 });
    // ...and the next caller dials a fresh connection through the healthy path.
    const next = await db.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    expect(next.rows[0]?.pid).not.toBe(stuckPid);
    await settled({ total: 1, idle: 1, waiting: 0 });
  });

  it('lets a waiting caller through once a stalled BEGIN gives its slot back', async () => {
    proxy.stall();
    const stuck = db.transaction(async () => 'unreachable').catch((e: Error) => e);
    await new Promise((r) => setTimeout(r, 100));
    // A Drizzle query is lazy: it only runs once something awaits it.
    const waiting = Promise.resolve(db.execute<{ ok: number }>(sql`select 1 as ok`));
    await new Promise((r) => setTimeout(r, 50));
    expect(pool.waitingCount).toBe(1);
    expect(hasCause(/Query read timeout/)(await stuck)).toBe(true);
    // The waiter inherits the replacement connection instead of timing out for lack of a slot.
    await expect(waiting).resolves.toBeDefined();
    await settled({ total: 1, idle: 1, waiting: 0 });
  });

  it('destroys the connection when a query inside the transaction hangs', async () => {
    const pids: number[] = [];
    await expect(
      db.transaction(async (tx) => {
        const res = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        pids.push(res.rows[0]?.pid as number);
        proxy.stall();
        await tx.execute(sql`select 1`); // never answered
      }),
    ).rejects.toSatisfy(hasCause(/Query read timeout/));
    await settled({ total: 0, idle: 0, waiting: 0 });
    const next = await db.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    expect(next.rows[0]?.pid).not.toBe(pids[0]);
  });

  it('destroys the connection when COMMIT hangs', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`select 1`);
        proxy.stall(); // the work is done; only the COMMIT is lost
      }),
    ).rejects.toSatisfy(hasCause(/Query read timeout/));
    await settled({ total: 0, idle: 0, waiting: 0 });
    await expect(db.execute(sql`select 1`)).resolves.toBeDefined();
  });

  it('destroys the connection when the network drops mid-transaction', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`select 1`);
        proxy.cut();
        await tx.execute(sql`select 2`);
      }),
    ).rejects.toSatisfy(hasCause(/terminated|ECONNRESET|not queryable/i));
    await settled({ total: 0, idle: 0, waiting: 0 });
    await expect(db.execute(sql`select 1`)).resolves.toBeDefined();
    await settled({ total: 1, idle: 1, waiting: 0 });
  });

  it('destroys the connection when the server kills its backend mid-transaction', async () => {
    const killer = new pg.Client({ connectionString: url.toString() });
    await killer.connect();
    try {
      await expect(
        db.transaction(async (tx) => {
          const res = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
          await killer.query('select pg_terminate_backend($1)', [res.rows[0]?.pid]);
          await tx.execute(sql`select 2`);
        }),
      ).rejects.toThrow();
    } finally {
      await killer.end();
    }
    await settled({ total: 0, idle: 0, waiting: 0 });
    await expect(db.execute(sql`select 1`)).resolves.toBeDefined();
  });

  it('does not leak slots across repeated failures', async () => {
    for (let i = 0; i < 3; i++) {
      proxy.stall();
      await expect(db.transaction(async (tx) => tx.execute(sql`select 1`))).rejects.toSatisfy(
        hasCause(/Query read timeout/),
      );
      await settled({ total: 0, idle: 0, waiting: 0 });
      // Recovery: a healthy transaction on a fresh connection works between failures.
      const tag = randomUUID();
      const out = await db.transaction(async (tx) => {
        const res = await tx.execute<{ tag: string }>(sql`select ${tag}::text as tag`);
        return res.rows[0]?.tag;
      });
      expect(out).toBe(tag);
      await settled({ total: 1, idle: 1, waiting: 0 });
    }
  });
});
