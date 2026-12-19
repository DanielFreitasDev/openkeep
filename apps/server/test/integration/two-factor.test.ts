import { createHash, createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { twoFactor, user } from '../../src/db/schema/auth.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const PASSWORD = 'password-123';
const ORIGIN = 'http://localhost:5173';

/** RFC 4648 base32, as in an otpauth:// URI. */
function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of input.replace(/=+$/, '').toUpperCase()) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error(`not base32: ${char}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** RFC 6238 TOTP (SHA-1, 30 s, 6 digits) — what an authenticator app shows. */
function totp(uri: string, at = Date.now()): string {
  const secret = new URL(uri).searchParams.get('secret') ?? '';
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** A six-digit code that is not the current one (nor its neighbours). */
function wrongCode(uri: string): string {
  const valid = new Set([-30_000, 0, 30_000].map((d) => totp(uri, Date.now() + d)));
  for (let n = 0; ; n++) {
    const candidate = String(n).padStart(6, '0');
    if (!valid.has(candidate)) return candidate;
  }
}

let addressSeq = 0;
const nextAddress = () => `10.92.${Math.floor(addressSeq / 250)}.${(addressSeq++ % 250) + 1}`;

const cookieHeader = (cookies: { name: string; value: string }[]) =>
  cookies
    .filter((c) => c.value !== '')
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

describe('two-step verification (TOTP)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  const post = (url: string, payload: object, cookie?: string, remoteAddress = nextAddress()) =>
    t.app.inject({
      method: 'POST',
      url,
      remoteAddress,
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
      payload,
    });

  const signIn = (email: string, cookie?: string, remoteAddress?: string) =>
    post('/api/auth/sign-in/email', { email, password: PASSWORD }, cookie, remoteAddress);

  /** Signs up and turns TOTP on; returns the otpauth URI, backup codes and session. */
  async function enrolled(email: string) {
    const cookie = await t.signUp(email, 'Two Step', PASSWORD);
    const enable = await post('/api/auth/two-factor/enable', { password: PASSWORD }, cookie);
    expect(enable.statusCode, enable.body).toBe(200);
    const { totpURI, backupCodes } = enable.json() as { totpURI: string; backupCodes: string[] };
    const confirm = await post('/api/auth/two-factor/verify-totp', { code: totp(totpURI) }, cookie);
    expect(confirm.statusCode, confirm.body).toBe(200);
    // Turning it on rotates the session, as the browser's cookie jar would see.
    return { totpURI, backupCodes, cookie: cookieHeader(confirm.cookies) };
  }

  const twoFactorEnabled = async (email: string) => {
    const [row] = await t.db.select().from(user).where(eq(user.email, email));
    return row?.twoFactorEnabled;
  };

  it('turns on only with the password, and only once a code confirms the app', async () => {
    const cookie = await t.signUp('enroll@example.com', 'Enroll', PASSWORD);
    const wrong = await post('/api/auth/two-factor/enable', { password: 'not-it' }, cookie);
    expect(wrong.statusCode).toBe(400);

    const enable = await post('/api/auth/two-factor/enable', { password: PASSWORD }, cookie);
    expect(enable.statusCode).toBe(200);
    const { totpURI, backupCodes } = enable.json();
    expect(totpURI).toMatch(/^otpauth:\/\/totp\/OpenKeep:enroll%40example\.com\?/);
    expect(backupCodes).toHaveLength(10);
    // Scanned but not confirmed: sign-in is not gated yet.
    expect(await twoFactorEnabled('enroll@example.com')).toBe(false);
    expect((await signIn('enroll@example.com')).json().twoFactorRedirect).toBeUndefined();

    const bad = await post(
      '/api/auth/two-factor/verify-totp',
      { code: wrongCode(totpURI) },
      cookie,
    );
    expect(bad.statusCode).toBe(401);
    expect(await twoFactorEnabled('enroll@example.com')).toBe(false);

    const ok = await post('/api/auth/two-factor/verify-totp', { code: totp(totpURI) }, cookie);
    expect(ok.statusCode).toBe(200);
    expect(await twoFactorEnabled('enroll@example.com')).toBe(true);
    // The secret and the codes are stored encrypted, not as given.
    const [row] = await t.db.select().from(twoFactor);
    expect(row?.secret).not.toContain(new URL(totpURI).searchParams.get('secret'));
    expect(row?.backupCodes).not.toContain(backupCodes[0]);
  });

  it('challenges after the password and opens a session only for the right code', async () => {
    const { totpURI } = await enrolled('challenge@example.com');
    const first = await signIn('challenge@example.com');
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    expect(first.cookies.some((c) => c.name.includes('session_token') && c.value)).toBe(false);
    const challenge = cookieHeader(first.cookies);

    const wrong = await post(
      '/api/auth/two-factor/verify-totp',
      { code: wrongCode(totpURI) },
      challenge,
    );
    expect(wrong.statusCode).toBe(401);

    const right = await post(
      '/api/auth/two-factor/verify-totp',
      { code: totp(totpURI) },
      challenge,
    );
    expect(right.statusCode).toBe(200);
    const session = cookieHeader(right.cookies);
    const me = await t.app.inject({
      method: 'GET',
      url: '/api/auth/get-session',
      headers: { cookie: session },
    });
    expect(me.json().user.email).toBe('challenge@example.com');

    // The challenge is spent: it cannot open a second session.
    const replay = await post(
      '/api/auth/two-factor/verify-totp',
      { code: totp(totpURI) },
      challenge,
    );
    expect(replay.statusCode).toBe(401);
  });

  it('skips the challenge on a trusted device, and only there', async () => {
    const { totpURI } = await enrolled('trust@example.com');
    const challenge = cookieHeader((await signIn('trust@example.com')).cookies);
    const verified = await post(
      '/api/auth/two-factor/verify-totp',
      { code: totp(totpURI), trustDevice: true },
      challenge,
    );
    const trust = verified.cookies.find((c) => c.name.includes('trust_device') && c.value);
    expect(trust).toBeTruthy();

    const trusted = await signIn('trust@example.com', `${trust?.name}=${trust?.value}`);
    expect(trusted.json().twoFactorRedirect).toBeUndefined();
    expect(trusted.cookies.some((c) => c.name.includes('session_token') && c.value)).toBe(true);

    const elsewhere = await signIn('trust@example.com');
    expect(elsewhere.json().twoFactorRedirect).toBe(true);
  });

  it('recovers with a backup code, each code once, and regenerates them with the password', async () => {
    const { backupCodes, cookie } = await enrolled('backup@example.com');
    const [code] = backupCodes;

    const challenge = cookieHeader((await signIn('backup@example.com')).cookies);
    const used = await post('/api/auth/two-factor/verify-backup-code', { code }, challenge);
    expect(used.statusCode, used.body).toBe(200);

    const again = cookieHeader((await signIn('backup@example.com')).cookies);
    const reused = await post('/api/auth/two-factor/verify-backup-code', { code }, again);
    expect(reused.statusCode).toBe(401);

    const noPassword = await post(
      '/api/auth/two-factor/generate-backup-codes',
      { password: 'not-it' },
      cookie,
    );
    expect(noPassword.statusCode).toBe(400);
    const fresh = await post(
      '/api/auth/two-factor/generate-backup-codes',
      { password: PASSWORD },
      cookie,
    );
    expect(fresh.statusCode).toBe(200);
    const next = fresh.json().backupCodes as string[];
    expect(next).toHaveLength(10);

    // The old set is gone with the regeneration.
    const old = cookieHeader((await signIn('backup@example.com')).cookies);
    const stale = await post(
      '/api/auth/two-factor/verify-backup-code',
      { code: backupCodes[1] },
      old,
    );
    expect(stale.statusCode).toBe(401);
    const current = await post('/api/auth/two-factor/verify-backup-code', { code: next[0] }, old);
    expect(current.statusCode).toBe(200);
  });

  it('turns off only with the password', async () => {
    const { cookie } = await enrolled('off@example.com');
    const wrong = await post('/api/auth/two-factor/disable', { password: 'not-it' }, cookie);
    expect(wrong.statusCode).toBe(400);
    expect(await twoFactorEnabled('off@example.com')).toBe(true);

    const off = await post('/api/auth/two-factor/disable', { password: PASSWORD }, cookie);
    expect(off.statusCode).toBe(200);
    expect(await twoFactorEnabled('off@example.com')).toBe(false);
    const plain = await signIn('off@example.com');
    expect(plain.json().twoFactorRedirect).toBeUndefined();
  });

  it('caps guesses per challenge and locks the account after ten failures', async () => {
    const { totpURI } = await enrolled('locked@example.com');
    const guess = async (challenge: string) =>
      (await post('/api/auth/two-factor/verify-totp', { code: wrongCode(totpURI) }, challenge))
        .statusCode;

    // Five wrong codes spend a challenge; the sixth is refused outright.
    const first = cookieHeader((await signIn('locked@example.com')).cookies);
    for (let i = 0; i < 5; i++) expect(await guess(first)).toBe(401);
    expect(await guess(first)).toBe(400);

    const second = cookieHeader((await signIn('locked@example.com')).cookies);
    for (let i = 0; i < 5; i++) expect(await guess(second)).toBe(401);

    // Ten consecutive failures: even the right code waits out the lock.
    const third = cookieHeader((await signIn('locked@example.com')).cookies);
    const right = await post('/api/auth/two-factor/verify-totp', { code: totp(totpURI) }, third);
    expect(right.statusCode).toBe(429);
  });

  it('holds second-factor guesses from one address to the credential rate limit', async () => {
    const { totpURI } = await enrolled('flood@example.com');
    const address = nextAddress();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await post(
        '/api/auth/two-factor/verify-totp',
        { code: wrongCode(totpURI) },
        undefined,
        address,
      );
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 10).every((s) => s !== 429)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('asks for the second factor before resuming an MCP connector authorization', async () => {
    const { totpURI } = await enrolled('connector@example.com');
    const verifier = 'two-factor-verifier-two-factor-verifier-two-factor';
    const registered = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/register',
      payload: {
        redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
        client_name: 'Gated Connector',
        token_endpoint_auth_method: 'none',
      },
    });
    const authorize = await t.app.inject({
      method: 'GET',
      url: '/api/auth/oauth2/authorize',
      query: {
        client_id: registered.json().client_id,
        response_type: 'code',
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
        scope: 'openid offline_access',
      },
    });
    const login = new URL(authorize.headers.location as string, ORIGIN);
    expect(login.pathname).toBe('/login');
    const oauthQuery = login.search.slice(1);

    // The password alone does not reach the consent screen…
    const password = await post('/api/auth/sign-in/email', {
      email: 'connector@example.com',
      password: PASSWORD,
      oauth_query: oauthQuery,
    });
    expect(password.json()).toMatchObject({ twoFactorRedirect: true });

    // …the second factor does.
    const verified = await post(
      '/api/auth/two-factor/verify-totp',
      { code: totp(totpURI), oauth_query: oauthQuery },
      cookieHeader(password.cookies),
    );
    expect(verified.statusCode, verified.body).toBe(200);
    expect(new URL(verified.json().url as string, ORIGIN).pathname).toBe('/oauth/consent');
  });

  it('serves no email or SMS code routes', async () => {
    const cookie = await t.signUp('no-otp@example.com', 'No OTP', PASSWORD);
    for (const url of ['/api/auth/two-factor/send-otp', '/api/auth/two-factor/verify-otp']) {
      const res = await post(url, { code: '123456' }, cookie);
      expect(res.statusCode, url).toBe(404);
    }
  });
});
