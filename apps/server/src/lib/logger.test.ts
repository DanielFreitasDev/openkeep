import { Writable } from 'node:stream';
import fastify from 'fastify';
import { pino, symbols } from 'pino';
import { describe, expect, it } from 'vitest';
import { testConfig } from '../../test/helpers.js';
import { buildLogger, redactAuthUrl, serializeRequest } from './logger.js';

describe('redactAuthUrl', () => {
  it('replaces an OAuth callback code and state', () => {
    expect(
      redactAuthUrl('/api/auth/callback/google?state=abc123&code=4%2F0AQSTgQ&scope=email'),
    ).toBe('/api/auth/callback/google?state=[redacted]&code=[redacted]&scope=email');
    expect(
      redactAuthUrl('/api/auth/oauth2/callback/oidc?code=xyz&state=s&iss=https%3A%2F%2Fid'),
    ).toBe('/api/auth/oauth2/callback/oidc?code=[redacted]&state=[redacted]&iss=https%3A%2F%2Fid');
  });

  it('replaces tokens and a provider error description', () => {
    expect(
      redactAuthUrl('/api/auth/callback/github?error=access_denied&error_description=user+said+no'),
    ).toBe('/api/auth/callback/github?error=access_denied&error_description=[redacted]');
    expect(redactAuthUrl('/api/auth/callback/x?id_token=a.b.c&access_token=t')).toBe(
      '/api/auth/callback/x?id_token=[redacted]&access_token=[redacted]',
    );
  });

  it('leaves other routes and URLs without a query alone', () => {
    expect(redactAuthUrl('/api/notes?code=1')).toBe('/api/notes?code=1');
    expect(redactAuthUrl('/api/auth/callback/google')).toBe('/api/auth/callback/google');
    expect(redactAuthUrl(undefined)).toBeUndefined();
  });
});

describe('the request log', () => {
  it('is wired into the app logger', () => {
    const logger = buildLogger(testConfig()) as unknown as Record<symbol, { req?: unknown }>;
    expect(logger[symbols.serializersSym]?.req).toBe(serializeRequest);
  });

  it('never prints a callback code, through Fastify and pino as the app wires them', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const logger = pino({ level: 'info', serializers: { req: serializeRequest } }, stream);
    const app = fastify({ loggerInstance: logger });
    app.get('/api/auth/callback/:provider', async () => ({ ok: true }));
    await app.inject({ url: '/api/auth/callback/google?state=st4te&code=s3cret-code' });
    await app.close();
    const log = lines.join('');
    expect(log).toContain('/api/auth/callback/google?state=[redacted]&code=[redacted]');
    expect(log).not.toContain('s3cret-code');
    expect(log).not.toContain('st4te');
  });
});
