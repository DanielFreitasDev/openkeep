import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IngestedEvent } from '../fake-ingest.js';
import { startFakeIngest } from '../fake-ingest.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

type Ingest = Awaited<ReturnType<typeof startFakeIngest>>;

/** A route that dies with a message full of things that must not leave the instance. */
function addBoom(t: TestApp) {
  t.app.get('/api/boom/:id', async () => {
    throw new Error(
      'could not save "my secret diary entry" for ana@example.com token=hunter2 cookie: sid=abc',
    );
  });
}

const SECRETS = ['my secret diary entry', 'ana@example.com', 'hunter2', 'sid=abc'];

function expectNoSecrets(event: IngestedEvent) {
  for (const secret of SECRETS) expect(event.raw).not.toContain(secret);
}

describe('error reporting', () => {
  describe('with no DSN (the default)', () => {
    let t: TestApp;
    let ingest: Ingest;
    beforeAll(async () => {
      ingest = await startFakeIngest();
      t = await createTestApp();
      addBoom(t);
    });
    afterAll(async () => {
      await t.close();
      await ingest.close();
    });

    it('says so in the instance meta and has no reporting endpoint', async () => {
      const meta = await t.app.inject({ method: 'GET', url: '/api/meta' });
      expect(meta.json().errorReporting).toBe(false);
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/client-errors',
        payload: { message: 'x' },
      });
      expect(res.statusCode).toBe(404);
    });

    it('sends nothing when the server fails', async () => {
      const res = await t.app.inject({ method: 'GET', url: '/api/boom/1' });
      expect(res.statusCode).toBe(500);
      await t.app.errorReporter.flush();
      expect(t.app.errorReporter.enabled).toBe(false);
      expect(ingest.events).toHaveLength(0);
    });
  });

  describe('with a DSN', () => {
    let t: TestApp;
    let ingest: Ingest;
    let cookie: string;
    beforeAll(async () => {
      ingest = await startFakeIngest();
      t = await createTestApp({ ERROR_REPORTING_DSN: ingest.dsn });
      addBoom(t);
      cookie = await t.signUp('reporter@example.com');
      // Browser reports are an OpenKeep extra.
      const extras = await t.app.inject({
        method: 'PATCH',
        url: '/api/settings',
        headers: { cookie },
        payload: { openkeepExtras: true },
      });
      expect(extras.statusCode).toBe(200);
    });
    afterAll(async () => {
      await t.close();
      await ingest.close();
    });

    it('announces itself in the instance meta', async () => {
      const meta = await t.app.inject({ method: 'GET', url: '/api/meta' });
      expect(meta.json().errorReporting).toBe(true);
    });

    it('sends an unhandled server error, scrubbed, with the route template', async () => {
      ingest.events.length = 0;
      const res = await t.app.inject({
        method: 'GET',
        url: '/api/boom/0190a8f2-1c3b-7d4e-8f50-123456789abc?q=private+words',
        headers: { cookie, authorization: 'Bearer okp_secrettoken123456' },
      });
      // The caller still gets the same opaque 500 as without reporting.
      expect(res.statusCode).toBe(500);
      expect(res.json().code).toBe('internal_error');
      await t.app.errorReporter.flush();

      expect(ingest.events).toHaveLength(1);
      const [event] = ingest.events as [IngestedEvent];
      expect(event.path).toBe('/api/42/envelope/');
      expect(event.authHeader).toContain('sentry_key=testkey');
      expect(event.event.exception.values[0]?.type).toBe('Error');
      expect(event.event.exception.values[0]?.value).toContain('could not save');
      expect(event.event.request).toEqual({ method: 'GET', url: '/api/boom/:id' });
      expect(event.event.tags).toMatchObject({ source: 'server', status: '500' });
      expectNoSecrets(event);
      // Nothing about the request travels: no cookie, token, query or user.
      expect(event.raw).not.toContain('okp_secrettoken');
      expect(event.raw).not.toContain('private+words');
      expect(event.raw).not.toContain('reporter@example.com');
      expect(event.event.user).toBeUndefined();
    });

    it('does not report client mistakes (4xx)', async () => {
      ingest.events.length = 0;
      const res = await t.app.inject({
        method: 'GET',
        url: '/api/notes/not-a-uuid',
        headers: { cookie },
      });
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(res.statusCode).toBeLessThan(500);
      await t.app.errorReporter.flush();
      expect(ingest.events).toHaveLength(0);
    });

    it('forwards a browser error from a signed-in account, scrubbed again here', async () => {
      ingest.events.length = 0;
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/client-errors',
        headers: { cookie },
        payload: {
          name: 'TypeError',
          message:
            'Cannot read properties of undefined for ana@example.com note "my secret diary entry"',
          stack: 'at render (https://keep.example.com/assets/index-Ab12.js?v=1:10:20)',
          route: '/label/0190a8f2-1c3b-7d4e-8f50-123456789abc?q=private',
          kind: 'error',
        },
      });
      expect(res.statusCode).toBe(204);
      await t.app.errorReporter.flush();

      expect(ingest.events).toHaveLength(1);
      const [event] = ingest.events as [IngestedEvent];
      expect(event.event.platform).toBe('javascript');
      expect(event.event.tags.source).toBe('client');
      expect(event.event.request?.url).toBe('/label/:id');
      expect(event.event.exception.values[0]?.stacktrace?.frames[0]?.filename).toBe(
        'assets/index-Ab12.js',
      );
      expect(event.raw).not.toContain('ana@example.com');
      expect(event.raw).not.toContain('?v=1');
      expect(event.raw).not.toContain('private');
    });

    it('accepts a report from the login page (no session)', async () => {
      ingest.events.length = 0;
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/client-errors',
        payload: { message: 'login page exploded' },
      });
      expect(res.statusCode).toBe(204);
      await t.app.errorReporter.flush();
      expect(ingest.events).toHaveLength(1);
    });

    it('sends nothing for an account with OpenKeep extras off', async () => {
      const plain = await t.signUp('plain-reporter@example.com');
      ingest.events.length = 0;
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/client-errors',
        headers: { cookie: plain },
        payload: { message: 'extras are off' },
      });
      expect(res.statusCode).toBe(204);
      await t.app.errorReporter.flush();
      expect(ingest.events).toHaveLength(0);
    });

    it('honours an account that opted out, on the server too', async () => {
      const patched = await t.app.inject({
        method: 'PATCH',
        url: '/api/settings',
        headers: { cookie },
        payload: { errorReports: false },
      });
      expect(patched.json().errorReports).toBe(false);
      ingest.events.length = 0;
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/client-errors',
        headers: { cookie },
        payload: { message: 'opted out of this one' },
      });
      expect(res.statusCode).toBe(204);
      await t.app.errorReporter.flush();
      expect(ingest.events).toHaveLength(0);
    });

    it('rejects malformed and oversized reports without reaching the endpoint', async () => {
      ingest.events.length = 0;
      const bad = await t.app.inject({
        method: 'POST',
        url: '/api/client-errors',
        payload: { stack: 'no message' },
      });
      expect(bad.statusCode).toBe(400);
      const huge = await t.app.inject({
        method: 'POST',
        url: '/api/client-errors',
        payload: { message: 'x'.repeat(40_000) },
      });
      expect(huge.statusCode).toBeGreaterThanOrEqual(400);
      await t.app.errorReporter.flush();
      expect(ingest.events).toHaveLength(0);
    });

    it('keeps working when the endpoint is down', async () => {
      ingest.setDown(true);
      ingest.events.length = 0;
      const boom = await t.app.inject({ method: 'GET', url: '/api/boom/2' });
      expect(boom.statusCode).toBe(500);
      const client = await t.app.inject({
        method: 'POST',
        url: '/api/client-errors',
        payload: { message: 'while it is down' },
      });
      expect(client.statusCode).toBe(204);
      await expect(t.app.errorReporter.flush()).resolves.toBeUndefined();
      // The app itself is untouched.
      const health = await t.app.inject({ method: 'GET', url: '/api/healthz' });
      expect(health.statusCode).toBe(200);
      ingest.setDown(false);
    });
  });

  describe('with a DSN nobody is listening on', () => {
    let t: TestApp;
    beforeAll(async () => {
      // A port that was open a moment ago and is now closed.
      const ingest = await startFakeIngest();
      const dsn = ingest.dsn;
      await ingest.close();
      t = await createTestApp({ ERROR_REPORTING_DSN: dsn });
      addBoom(t);
    });
    afterAll(async () => {
      await t.close();
    });

    it('answers requests exactly as usual', async () => {
      const res = await t.app.inject({ method: 'GET', url: '/api/boom/3' });
      expect(res.statusCode).toBe(500);
      await expect(t.app.errorReporter.flush()).resolves.toBeUndefined();
      const health = await t.app.inject({ method: 'GET', url: '/api/healthz' });
      expect(health.statusCode).toBe(200);
    });
  });
});
