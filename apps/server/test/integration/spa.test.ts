import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Attachment, FullNote } from '@openkeep/shared';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_CSP } from '../../src/plugins/security.js';
import { SPA_CSP } from '../../src/plugins/static.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/**
 * Boots the app exactly like the production container does (isProd + a built
 * web dist) — this is the only path where the SPA plugin registers, so it is
 * invisible to every other test. Regression for the boot crash where both the
 * error handler and the SPA plugin tried to claim the root not-found handler.
 */
describe('production SPA serving', () => {
  let t: TestApp;
  let distDir: string;
  const prevWebDistDir = process.env.WEB_DIST_DIR;

  beforeAll(async () => {
    distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openkeep-web-dist-'));
    fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><title>OpenKeep</title>');
    fs.mkdirSync(path.join(distDir, 'assets'));
    fs.writeFileSync(path.join(distDir, 'assets', 'app-abc123.js'), 'console.log("ok");');

    process.env.WEB_DIST_DIR = distDir;
    t = await createTestApp({ NODE_ENV: 'production' });
  });

  afterAll(async () => {
    if (prevWebDistDir === undefined) delete process.env.WEB_DIST_DIR;
    else process.env.WEB_DIST_DIR = prevWebDistDir;
    await t.close();
    fs.rmSync(distDir, { recursive: true, force: true });
  });

  it('serves index.html at / with the strict CSP and no-cache', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['content-security-policy']).toBe(SPA_CSP);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.body).toContain('OpenKeep');
  });

  // The composer previews a picked image from `URL.createObjectURL(file)`
  // before it is uploaded. Dropping `blob:` breaks that preview in production
  // only — dev is served by Vite, which sends no CSP.
  it('allows blob: images so pre-upload previews render', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/' });
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("img-src 'self' data: blob:");
  });

  it('marks a public share page noindex, and only that page', async () => {
    const share = await t.app.inject({ method: 'GET', url: '/s/some-token' });
    expect(share.statusCode).toBe(200);
    expect(share.headers['x-robots-tag']).toBe('noindex, nofollow');
    const board = await t.app.inject({ method: 'GET', url: '/archive' });
    expect(board.headers['x-robots-tag']).toBeUndefined();
  });

  it('answers /metrics with a 404 while metrics are off, not with the SPA', async () => {
    for (const url of ['/metrics', '/metrics?x=1']) {
      const res = await t.app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(404);
      expect(res.headers['content-type']).toContain('application/problem+json');
    }
    // A client-side route still falls back to the app.
    expect((await t.app.inject({ method: 'GET', url: '/metrics-board' })).statusCode).toBe(200);
  });

  it('serves hashed assets as immutable', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('falls back to index.html for client routes', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/labels/some-uuid' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['content-security-policy']).toBe(SPA_CSP);
    expect(res.body).toContain('OpenKeep');
  });

  it('keeps problem+json 404s for unknown API routes', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/definitely-not-a-route' });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.json()).toMatchObject({ code: 'not_found', status: 404 });
  });

  // The SPA and the API are served by the same origin but need opposite
  // policies: the app must load its own assets, a JSON payload must load
  // nothing at all.
  it('sends the locked-down API CSP on JSON responses', async () => {
    const ok = await t.app.inject({ method: 'GET', url: '/api/healthz' });
    expect(ok.headers['content-security-policy']).toBe(API_CSP);

    const problem = await t.app.inject({ method: 'GET', url: '/api/definitely-not-a-route' });
    expect(problem.headers['content-security-policy']).toBe(API_CSP);
  });

  // The policy is for JSON payloads only: a download keeps the headers it sets
  // for itself (nosniff, disposition), and an image or recording served under
  // `default-src 'none'` would be a bad citizen of its own tab.
  it('does not put the API CSP on attachment downloads', async () => {
    const cookie = await t.signUp('csp-files@example.com', 'Files');
    const note = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie },
        payload: { title: 'Downloads' },
      })
    ).json() as FullNote;

    const multipart = (body: Buffer, filename: string, type: string) => {
      const boundary = `----okboundary${Math.random().toString(36).slice(2)}`;
      return {
        payload: Buffer.concat([
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
          ),
          body,
          Buffer.from(`\r\n--${boundary}--\r\n`),
        ]),
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      };
    };
    const png = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();
    const uploads: [string, Buffer, string, string][] = [
      ['attachments', png, 'pic.png', 'image/png'],
      ['files', Buffer.from('plain text file'), 'notes.txt', 'text/plain'],
    ];
    for (const [route, body, filename, type] of uploads) {
      const { payload, headers } = multipart(body, filename, type);
      const up = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/${route}`,
        headers: { ...headers, cookie },
        payload,
      });
      expect(up.statusCode).toBe(201);
      const att = up.json() as Attachment;

      for (const variant of att.hasThumb ? ['file', 'thumb'] : ['file']) {
        const res = await t.app.inject({
          method: 'GET',
          url: `/api/attachments/${att.id}/${variant}`,
          headers: { cookie },
        });
        expect(res.statusCode).toBe(200);
        expect(res.headers['content-type']).not.toMatch(/json/);
        expect(res.headers['content-security-policy']).toBeUndefined();
        expect(res.headers['x-content-type-options']).toBe('nosniff');
      }
    }
  });

  it('leaves the SPA CSP alone', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/' });
    expect(res.headers['content-security-policy']).toBe(SPA_CSP);
  });

  it('keeps problem+json 404s for non-GET requests outside /api', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/labels/some-uuid' });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });
});
