import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { passkey, session, user } from '../../src/db/schema/auth.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const ORIGIN = 'http://localhost:5173';

let addressSeq = 0;
const nextAddress = () => `10.93.${Math.floor(addressSeq / 250)}.${(addressSeq++ % 250) + 1}`;

/**
 * The server side of passkeys: ceremony options, ownership of the stored
 * credentials, and refusal of anything that is not a real assertion. The
 * WebAuthn ceremonies themselves run against Chromium's virtual authenticator
 * in e2e/tests/security.spec.ts.
 */
describe('passkeys', () => {
  let t: TestApp;
  let alice: string;
  let bob: string;
  let aliceId: string;

  beforeAll(async () => {
    t = await createTestApp();
    alice = await t.signUp('alice-passkey@example.com', 'Alice');
    bob = await t.signUp('bob-passkey@example.com', 'Bob');
    const [row] = await t.db.select().from(user).where(eq(user.email, 'alice-passkey@example.com'));
    aliceId = row?.id ?? '';
  });
  afterAll(async () => {
    await t.close();
  });

  const call = (method: 'GET' | 'POST', url: string, cookie?: string, payload?: object) =>
    t.app.inject({
      method,
      url,
      remoteAddress: nextAddress(),
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
      ...(payload ? { payload } : {}),
    });

  const seedPasskey = async (id: string, userId: string, name = 'Laptop') => {
    await t.db.insert(passkey).values({
      id,
      name,
      publicKey: 'pQECAyYgASFYIA',
      userId,
      credentialID: `cred-${id}`,
      counter: 0,
      deviceType: 'singleDevice',
      backedUp: false,
      transports: 'internal',
    });
  };

  it('offers registration to a signed-in account, for this site', async () => {
    const res = await call('GET', '/api/auth/passkey/generate-register-options', alice);
    expect(res.statusCode, res.body).toBe(200);
    const options = res.json();
    expect(options.rp).toEqual({ id: 'localhost', name: 'OpenKeep' });
    expect(options.user.name).toBe('alice-passkey@example.com');
    expect(options.challenge).toMatch(/^[A-Za-z0-9_-]{20,}$/);

    const anonymous = await call('GET', '/api/auth/passkey/generate-register-options');
    expect(anonymous.statusCode).toBe(401);
  });

  it('asks for a recent sign-in before adding a passkey', async () => {
    const cookie = await t.signUp('stale-passkey@example.com', 'Stale');
    const [row] = await t.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, 'stale-passkey@example.com'));
    await t.db
      .update(session)
      .set({ createdAt: new Date(Date.now() - 2 * 24 * 3600_000) })
      .where(eq(session.userId, row?.id ?? ''));
    const res = await call('GET', '/api/auth/passkey/generate-register-options', cookie);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('SESSION_NOT_FRESH');
  });

  it('stores nothing for a registration response that is not a real attestation', async () => {
    await call('GET', '/api/auth/passkey/generate-register-options', alice);
    const res = await call('POST', '/api/auth/passkey/verify-registration', alice, {
      response: {
        id: 'Zm9v',
        rawId: 'Zm9v',
        type: 'public-key',
        response: { clientDataJSON: 'e30', attestationObject: 'oA' },
        clientExtensionResults: {},
      },
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(await t.db.select().from(passkey).where(eq(passkey.userId, aliceId))).toHaveLength(0);
  });

  it('lists, renames and revokes only your own passkeys', async () => {
    await seedPasskey('pk-alice', aliceId);

    const mine = await call('GET', '/api/auth/passkey/list-user-passkeys', alice);
    expect(mine.json().map((p: { id: string; name: string }) => [p.id, p.name])).toEqual([
      ['pk-alice', 'Laptop'],
    ]);
    const theirs = await call('GET', '/api/auth/passkey/list-user-passkeys', bob);
    expect(theirs.json()).toEqual([]);

    const hijackRename = await call('POST', '/api/auth/passkey/update-passkey', bob, {
      id: 'pk-alice',
      name: 'Mine now',
    });
    expect(hijackRename.statusCode).toBeGreaterThanOrEqual(400);
    const hijackDelete = await call('POST', '/api/auth/passkey/delete-passkey', bob, {
      id: 'pk-alice',
    });
    expect(hijackDelete.statusCode).toBeGreaterThanOrEqual(400);

    const blank = await call('POST', '/api/auth/passkey/update-passkey', alice, {
      id: 'pk-alice',
      name: '   ',
    });
    expect(blank.statusCode).toBe(400);
    const renamed = await call('POST', '/api/auth/passkey/update-passkey', alice, {
      id: 'pk-alice',
      name: 'Work laptop',
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().passkey.name).toBe('Work laptop');

    const revoked = await call('POST', '/api/auth/passkey/delete-passkey', alice, {
      id: 'pk-alice',
    });
    expect(revoked.statusCode).toBe(200);
    expect((await call('GET', '/api/auth/passkey/list-user-passkeys', alice)).json()).toEqual([]);
  });

  it('opens no session for an assertion it cannot verify', async () => {
    await seedPasskey('pk-sign-in', aliceId);
    const options = await call('GET', '/api/auth/passkey/generate-authenticate-options');
    expect(options.statusCode).toBe(200);
    expect(options.json().rpId).toBe('localhost');
    const challengeCookie = options.cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    const res = await call('POST', '/api/auth/passkey/verify-authentication', challengeCookie, {
      response: {
        id: 'cred-pk-sign-in',
        rawId: 'cred-pk-sign-in',
        type: 'public-key',
        response: {
          clientDataJSON: 'e30',
          authenticatorData: 'AA',
          signature: 'AA',
          userHandle: aliceId,
        },
        clientExtensionResults: {},
      },
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.cookies.some((c) => c.name.includes('session_token') && c.value)).toBe(false);
  });

  it('goes away with the account', async () => {
    await t.signUp('gone-passkey@example.com', 'Gone');
    const [row] = await t.db.select().from(user).where(eq(user.email, 'gone-passkey@example.com'));
    await seedPasskey('pk-gone', row?.id ?? '');
    await t.db.delete(user).where(eq(user.id, row?.id ?? ''));
    expect(await t.db.select().from(passkey).where(eq(passkey.id, 'pk-gone'))).toHaveLength(0);
  });
});
