import net, { type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDb, poolConfig, QUERY_TIMEOUT_MS } from './client.js';
import { MIGRATION_QUERY_TIMEOUT_MS } from './migrate.js';

// Nothing listens here; a pool only dials out on its first query.
const UNREACHABLE = 'postgres://openkeep@127.0.0.1:9/openkeep';

afterEach(() => {
  vi.useRealTimers();
});

describe('database pools never wait forever', () => {
  it('gives the app pool connect, read and keepalive limits', async () => {
    const { pool } = createDb(UNREACHABLE);
    try {
      expect(pool.options).toMatchObject({
        max: 10,
        connectionTimeoutMillis: 10_000,
        query_timeout: QUERY_TIMEOUT_MS,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10_000,
      });
    } finally {
      await pool.end();
    }
  });

  it('gives migrations a longer read limit, but still a finite one', () => {
    const config = poolConfig(UNREACHABLE, { max: 1, queryTimeoutMs: MIGRATION_QUERY_TIMEOUT_MS });
    expect(config.query_timeout).toBeGreaterThan(QUERY_TIMEOUT_MS);
    expect(config.query_timeout).toBe(MIGRATION_QUERY_TIMEOUT_MS);
    expect(config.connectionTimeoutMillis).toBeGreaterThan(0);
    expect(config.keepAlive).toBe(true);
  });

  it('gives up on a server that accepts the connection but never answers', async () => {
    // A peer that completes the TCP handshake and then stays silent: without a connect
    // limit, node-postgres waits for the startup reply forever.
    const sockets = new Set<net.Socket>();
    const silent = net.createServer((socket) => sockets.add(socket));
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as AddressInfo;

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { pool } = createDb(`postgres://openkeep@127.0.0.1:${port}/openkeep`);
    try {
      const outcome = pool.query('select 1').then(
        () => 'answered',
        (err: Error) => err.message,
      );
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(outcome).resolves.toMatch(/timeout/i);
    } finally {
      vi.useRealTimers();
      await pool.end();
      for (const socket of sockets) socket.destroy();
      silent.close();
    }
  });
});
