import { describe, expect, it } from 'vitest';
import { toGoogleError } from './http.js';

const res = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const reason = (r: string) => ({ error: { errors: [{ reason: r }], status: 'X' } });

describe('toGoogleError', () => {
  it('sends the person back to the consent screen for a lost token or a missing scope', async () => {
    expect((await toGoogleError(res(401, reason('authError')), 'Drive')).code).toBe(
      'google_not_connected',
    );
    expect((await toGoogleError(res(403, reason('insufficientPermissions')), 'Drive')).code).toBe(
      'google_not_connected',
    );
  });

  it('calls quota, outages and an API the operator never enabled "unavailable"', async () => {
    for (const [status, why] of [
      [403, 'userRateLimitExceeded'],
      [403, 'storageQuotaExceeded'],
      [429, 'rateLimitExceeded'],
      [403, 'accessNotConfigured'],
      [500, 'backendError'],
    ] as const) {
      const err = await toGoogleError(res(status, reason(why)), 'Drive');
      expect(err.code, why).toBe('google_unavailable');
      expect(err.status).toBe(502);
    }
  });

  it('copes with a body that is not JSON', async () => {
    const err = await toGoogleError(new Response('<html>oops</html>', { status: 502 }), 'Tasks');
    expect(err.code).toBe('google_unavailable');
  });
});
