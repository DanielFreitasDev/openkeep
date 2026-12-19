import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { API_CSP } from '../../src/plugins/security.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

describe('metrics endpoint', () => {
  describe('disabled (the default)', () => {
    let t: TestApp;
    beforeAll(async () => {
      t = await createTestApp();
    });
    afterAll(async () => {
      await t.close();
    });

    it('does not exist at all', async () => {
      const res = await t.app.inject({ method: 'GET', url: '/metrics' });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('enabled without a token', () => {
    let t: TestApp;
    beforeAll(async () => {
      t = await createTestApp({ METRICS_ENABLED: 'true' });
    });
    afterAll(async () => {
      await t.close();
    });

    it('serves the Prometheus text format', async () => {
      // Something to count first.
      await t.app.inject({ method: 'GET', url: '/api/healthz' });

      const res = await t.app.inject({ method: 'GET', url: '/metrics' });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/plain');
      expect(res.body).toContain('openkeep_http_requests_total');
      expect(res.body).toContain('route="/api/healthz"');
      // Default Node metrics keep their conventional names.
      expect(res.body).toContain('process_cpu_seconds_total');
      expect(res.body).toContain('nodejs_eventloop_lag_seconds');
    });

    it('exposes the live socket gauge and the job counters', async () => {
      const res = await t.app.inject({ method: 'GET', url: '/metrics' });
      expect(res.body).toContain('openkeep_ws_connections 0');
      expect(res.body).toContain('openkeep_job_runs_total');
    });

    // The text exposition is not JSON, so the API's `default-src 'none'` policy
    // (which belongs to JSON payloads) must not ride along.
    it('does not wear the JSON API CSP', async () => {
      const res = await t.app.inject({ method: 'GET', url: '/metrics' });
      expect(res.headers['content-type']).toContain('text/plain');
      expect(res.headers['content-security-policy']).not.toBe(API_CSP);
      expect(res.headers['content-security-policy']).toBeUndefined();
      // Control: the JSON healthcheck on the same app does carry it.
      const json = await t.app.inject({ method: 'GET', url: '/api/healthz' });
      expect(json.headers['content-security-policy']).toBe(API_CSP);
    });

    // A scanner walking random URLs must not be able to mint a label per path.
    it('labels unmatched requests as one series', async () => {
      await t.app.inject({ method: 'GET', url: '/api/nope-1' });
      await t.app.inject({ method: 'GET', url: '/api/nope-2' });
      const res = await t.app.inject({ method: 'GET', url: '/metrics' });
      expect(res.body).toContain('route="unmatched"');
      expect(res.body).not.toContain('nope-1');
    });
  });

  describe('enabled with a token', () => {
    let t: TestApp;
    const token = 'metrics-token-0123456789';
    beforeAll(async () => {
      t = await createTestApp({ METRICS_ENABLED: 'true', METRICS_TOKEN: token });
    });
    afterAll(async () => {
      await t.close();
    });

    it('rejects a missing or wrong bearer token', async () => {
      const anonymous = await t.app.inject({ method: 'GET', url: '/metrics' });
      expect(anonymous.statusCode).toBe(401);

      const wrong = await t.app.inject({
        method: 'GET',
        url: '/metrics',
        headers: { authorization: 'Bearer metrics-token-9876543210' },
      });
      expect(wrong.statusCode).toBe(401);
    });

    it('accepts the configured token', async () => {
      const res = await t.app.inject({
        method: 'GET',
        url: '/metrics',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('openkeep_http_requests_total');
    });
  });

  describe('with a real WebSocket open', () => {
    let t: TestApp;
    let baseUrl: string;
    let cookie: string;
    beforeAll(async () => {
      t = await createTestApp({ METRICS_ENABLED: 'true' });
      await t.app.listen({ port: 0, host: '127.0.0.1' });
      baseUrl = `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}`;
      cookie = await t.signUp('metrics-ws@example.com', 'Metrics WS');
    });
    afterAll(async () => {
      await t.close();
    });

    const gauge = async () => {
      const res = await t.app.inject({ method: 'GET', url: '/metrics' });
      const match = /^openkeep_ws_connections (\d+)$/m.exec(res.body);
      if (!match) throw new Error('openkeep_ws_connections missing from the scrape');
      return Number(match[1]);
    };

    const until = async (check: () => Promise<boolean>, timeoutMs = 5000) => {
      const deadline = Date.now() + timeoutMs;
      while (!(await check())) {
        if (Date.now() > deadline) throw new Error('timed out');
        await new Promise((r) => setTimeout(r, 25));
      }
    };

    it('counts the open socket at scrape time and drops it when it closes', async () => {
      expect(await gauge()).toBe(0);

      const socket = new WebSocket(`${baseUrl.replace('http', 'ws')}/api/ws`, {
        headers: { cookie },
      });
      await new Promise<void>((resolve, reject) => {
        socket.once('open', resolve);
        socket.once('error', reject);
      });
      await until(async () => (await gauge()) === 1);
      expect(await gauge()).toBe(1);

      const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
      socket.close();
      await closed;
      await until(async () => (await gauge()) === 0);
      expect(await gauge()).toBe(0);
    });
  });
});
