import { createServer } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, user } from '../../src/db/schema/auth.js';
import { setInstanceSettings } from '../../src/modules/admin/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';
import type { TestIdp } from './oidc-idp.js';
import { startTestIdp } from './oidc-idp.js';

const APP = 'http://localhost:5173';
const CALLBACK = `${APP}/api/auth/callback/oidc`;

let addressSeq = 0;
/** /api/auth POSTs are limited per client; each sign-in gets its own address. */
const nextAddress = () => `10.91.${Math.floor(addressSeq / 250)}.${(addressSeq++ % 250) + 1}`;

const cookieHeader = (cookies: { name: string; value: string }[]) =>
  cookies.map((c) => `${c.name}=${c.value}`).join('; ');

interface SsoResult {
  /** Where OpenKeep sent the browser after its callback. */
  location: string;
  /** The session cookie, when the sign-in produced one. */
  cookie: string | null;
}

/**
 * Drives "Continue with SSO" end to end without a browser: OpenKeep's
 * sign-in endpoint, every redirect at the real provider (cookies kept), and
 * OpenKeep's callback.
 */
async function ssoSignIn(t: TestApp): Promise<SsoResult> {
  const remoteAddress = nextAddress();
  const start = await t.app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/social',
    remoteAddress,
    payload: { provider: 'oidc', callbackURL: '/', errorCallbackURL: '/login' },
  });
  expect(start.statusCode, start.body).toBe(200);
  const appCookies = cookieHeader(start.cookies);

  const idpCookies = new Map<string, string>();
  let url = start.json().url as string;
  for (let hop = 0; hop < 10 && !url.startsWith(APP); hop++) {
    const res = await fetch(url, {
      redirect: 'manual',
      headers: { cookie: [...idpCookies].map(([k, v]) => `${k}=${v}`).join('; ') },
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [name, ...value] = (pair ?? '').split('=');
      if (name) idpCookies.set(name.trim(), value.join('='));
    }
    const location = res.headers.get('location');
    if (!location) throw new Error(`provider stopped at ${url}: ${res.status} ${await res.text()}`);
    url = new URL(location, url).toString();
  }
  expect(url.startsWith(`${CALLBACK}?`), url).toBe(true);

  const callback = new URL(url);
  const done = await t.app.inject({
    method: 'GET',
    url: callback.pathname + callback.search,
    remoteAddress,
    headers: { cookie: appCookies },
  });
  expect(done.statusCode, done.body).toBe(302);
  const session = done.cookies.filter((c) => c.name.includes('session_token') && c.value);
  return {
    location: done.headers.location as string,
    cookie: session.length > 0 ? cookieHeader(done.cookies) : null,
  };
}

async function whoAmI(t: TestApp, cookie: string) {
  const res = await t.app.inject({
    method: 'GET',
    url: '/api/auth/get-session',
    headers: { cookie },
  });
  return res.json() as { user: { id: string; email: string; name: string } } | null;
}

function oidcEnv(idp: TestIdp, extra: Record<string, string> = {}) {
  return {
    OIDC_ISSUER: idp.issuer,
    OIDC_CLIENT_ID: idp.clientId,
    OIDC_CLIENT_SECRET: idp.clientSecret,
    OIDC_BUTTON_LABEL: 'Authentik',
    ...extra,
  };
}

describe('generic OIDC sign-in', () => {
  let idp: TestIdp;
  let t: TestApp;

  beforeAll(async () => {
    idp = await startTestIdp(CALLBACK);
    idp.accounts.set('ada', { email: 'ada@example.com', emailVerified: true, name: 'Ada' });
    idp.accounts.set('pwd', { email: 'pwd@example.com', emailVerified: true, name: 'Pwd' });
    t = await createTestApp(oidcEnv(idp));
  });
  afterAll(async () => {
    await t.close();
    await idp.close();
  });

  it('offers the provider on the login page, under its label', async () => {
    const meta = await t.app.inject({ method: 'GET', url: '/api/meta' });
    expect(meta.json().oauth).toEqual({ google: false, github: false, oidc: 'Authentik' });
    expect(meta.json().passwordSignupEnabled).toBe(true);
  });

  it('creates the account on the first sign-in and finds it on the next', async () => {
    idp.next = { accountId: 'ada' };
    const first = await ssoSignIn(t);
    expect(first.location).toBe('/');
    expect(first.cookie).toBeTruthy();
    const me = await whoAmI(t, first.cookie ?? '');
    expect(me?.user).toMatchObject({ email: 'ada@example.com', name: 'Ada' });

    // A real session: the notes API answers.
    const notes = await t.app.inject({
      method: 'GET',
      url: '/api/notes',
      headers: { cookie: first.cookie ?? '' },
    });
    expect(notes.statusCode).toBe(200);

    const second = await ssoSignIn(t);
    expect((await whoAmI(t, second.cookie ?? ''))?.user.id).toBe(me?.user.id);
    const linked = await t.db
      .select()
      .from(account)
      .where(eq(account.userId, me?.user.id ?? ''));
    expect(linked.map((a) => [a.providerId, a.accountId])).toEqual([['oidc', 'ada']]);
  });

  it('signs out of OpenKeep only, and the next sign-in goes back through the provider', async () => {
    idp.next = { accountId: 'ada' };
    const { cookie } = await ssoSignIn(t);
    const out = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-out',
      remoteAddress: nextAddress(),
      headers: { cookie: cookie ?? '', origin: APP },
      payload: {},
    });
    expect(out.statusCode).toBe(200);
    // No RP-initiated logout: the provider session is the person's own.
    expect(out.json().redirect).toBeUndefined();
    expect(out.headers.location).toBeUndefined();
    // The browser drops both cookies; the session row itself is gone too.
    const cleared = out.cookies.filter((c) => c.name.includes('session') && c.value === '');
    expect(cleared.length).toBeGreaterThan(0);
    const token = (cookie ?? '').split('; ').find((c) => c.includes('session_token'));
    expect(await whoAmI(t, token ?? '')).toBeNull();

    const again = await ssoSignIn(t);
    expect((await whoAmI(t, again.cookie ?? ''))?.user.email).toBe('ada@example.com');
  });

  it('refuses to join an existing password account by default', async () => {
    await t.signUp('pwd@example.com', 'Password Person');
    idp.next = { accountId: 'pwd' };
    const result = await ssoSignIn(t);
    expect(result.cookie).toBeNull();
    expect(result.location).toBe(`${APP}/login?error=account_not_linked`.replace(APP, ''));

    const [row] = await t.db.select().from(user).where(eq(user.email, 'pwd@example.com'));
    const accounts = await t.db
      .select()
      .from(account)
      .where(eq(account.userId, row?.id ?? ''));
    expect(accounts.map((a) => a.providerId)).toEqual(['credential']);
  });

  it('sends a cancel at the provider back to the login page as access_denied', async () => {
    idp.next = 'deny';
    const result = await ssoSignIn(t);
    expect(result.cookie).toBeNull();
    const back = new URL(result.location, APP);
    expect(back.pathname).toBe('/login');
    expect(back.searchParams.get('error')).toBe('access_denied');
  });

  it('turns a first login away while the instance is closed to sign-ups', async () => {
    await setInstanceSettings(t.db, { signupEnabled: false });
    try {
      idp.accounts.set('late', { email: 'late@example.com', emailVerified: true, name: 'Late' });
      idp.next = { accountId: 'late' };
      const result = await ssoSignIn(t);
      expect(result.cookie).toBeNull();
      expect(new URL(result.location, APP).searchParams.get('error')).toBe('SIGNUP_DISABLED');
    } finally {
      await setInstanceSettings(t.db, { signupEnabled: true });
    }
  });

  it('keeps email/password sign-in working beside it', async () => {
    await t.signUp('plain@example.com', 'Plain', 'hunter2-hunter2');
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      remoteAddress: nextAddress(),
      payload: { email: 'plain@example.com', password: 'hunter2-hunter2' },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe('OIDC account linking by verified email', () => {
  let idp: TestIdp;
  let t: TestApp;

  beforeAll(async () => {
    idp = await startTestIdp(CALLBACK);
    idp.accounts.set('v', { email: 'verified@example.com', emailVerified: true, name: 'V' });
    idp.accounts.set('u', { email: 'unverified@example.com', emailVerified: false, name: 'U' });
    t = await createTestApp(oidcEnv(idp, { OIDC_ACCOUNT_LINKING: 'verified-email' }));
  });
  afterAll(async () => {
    await t.close();
    await idp.close();
  });

  it('joins an existing account when the provider vouches for the address', async () => {
    const cookie = await t.signUp('verified@example.com', 'Existing');
    const existing = await whoAmI(t, cookie);
    idp.next = { accountId: 'v' };
    const result = await ssoSignIn(t);
    expect((await whoAmI(t, result.cookie ?? ''))?.user.id).toBe(existing?.user.id);
  });

  it('still refuses when the provider does not vouch for it', async () => {
    await t.signUp('unverified@example.com', 'Existing');
    idp.next = { accountId: 'u' };
    const result = await ssoSignIn(t);
    expect(result.cookie).toBeNull();
    expect(new URL(result.location, APP).searchParams.get('error')).toBe('account_not_linked');
  });
});

describe('OIDC with password sign-up disabled', () => {
  let idp: TestIdp;
  let t: TestApp;

  beforeAll(async () => {
    idp = await startTestIdp(CALLBACK);
    idp.accounts.set('n', { email: 'newcomer@example.com', emailVerified: true, name: 'New' });
    t = await createTestApp(oidcEnv(idp, { DISABLE_PASSWORD_SIGNUP: 'true' }));
  });
  afterAll(async () => {
    await t.close();
    await idp.close();
  });

  it('closes the form and leaves the provider as the way in', async () => {
    const meta = await t.app.inject({ method: 'GET', url: '/api/meta' });
    expect(meta.json().passwordSignupEnabled).toBe(false);

    const form = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      remoteAddress: nextAddress(),
      payload: { email: 'form@example.com', password: 'password-123', name: 'Form' },
    });
    expect(form.statusCode).toBeGreaterThanOrEqual(400);

    idp.next = { accountId: 'n' };
    const result = await ssoSignIn(t);
    expect((await whoAmI(t, result.cookie ?? ''))?.user.email).toBe('newcomer@example.com');
  });
});

describe('OIDC provider that cannot be reached', () => {
  let t: TestApp;

  beforeAll(async () => {
    // A port that was free a moment ago: nothing answers there.
    const port = await new Promise<number>((resolve) => {
      const probe = createServer();
      probe.listen(0, '127.0.0.1', () => {
        const { port: p } = probe.address() as { port: number };
        probe.close(() => resolve(p));
      });
    });
    t = await createTestApp({
      OIDC_ISSUER: `http://127.0.0.1:${port}`,
      OIDC_CLIENT_ID: 'nobody',
      OIDC_CLIENT_SECRET: 'nothing',
    });
  });
  afterAll(async () => {
    await t.close();
  });

  it('boots, keeps passwords working, and answers the SSO button with an error', async () => {
    const cookie = await t.signUp('still-works@example.com');
    expect((await whoAmI(t, cookie))?.user.email).toBe('still-works@example.com');

    const startedAt = Date.now();
    const start = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/social',
      remoteAddress: nextAddress(),
      payload: { provider: 'oidc', callbackURL: '/', errorCallbackURL: '/login' },
    });
    expect(start.statusCode).toBeGreaterThanOrEqual(400);
    expect(start.json().url).toBeUndefined();
    expect(Date.now() - startedAt).toBeLessThan(15_000);
  });
});

describe('OIDC and ADMIN_EMAILS', () => {
  let idp: TestIdp;
  let t: TestApp;

  beforeAll(async () => {
    idp = await startTestIdp(CALLBACK);
    idp.accounts.set('boss', { email: 'boss@example.com', emailVerified: true, name: 'Boss' });
    idp.accounts.set('fake', { email: 'ops@example.com', emailVerified: false, name: 'Ops?' });
    idp.accounts.set('late', { email: 'late@example.com', emailVerified: true, name: 'Late' });
    idp.accounts.set('lateFake', {
      email: 'late-ops@example.com',
      emailVerified: false,
      name: 'Late ops?',
    });
    t = await createTestApp(
      oidcEnv(idp, {
        ADMIN_EMAILS: 'boss@example.com,ops@example.com,late@example.com,late-ops@example.com',
      }),
    );
  });
  afterAll(async () => {
    await t.close();
    await idp.close();
  });

  const adminMe = async (cookie: string) =>
    (await t.app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie } })).json();

  it('makes an admin of a listed address the provider vouches for', async () => {
    idp.next = { accountId: 'boss' };
    const { cookie } = await ssoSignIn(t);
    expect(await adminMe(cookie ?? '')).toEqual({ admin: true });
  });

  it('does not when the provider leaves the address unverified', async () => {
    idp.next = { accountId: 'fake' };
    const { cookie } = await ssoSignIn(t);
    expect(cookie).toBeTruthy();
    expect(await adminMe(cookie ?? '')).toEqual({ admin: false });
  });

  it('lets only a vouched-for admin address through a closed instance', async () => {
    await setInstanceSettings(t.db, { signupEnabled: false });
    try {
      idp.next = { accountId: 'lateFake' };
      const refused = await ssoSignIn(t);
      expect(refused.cookie).toBeNull();
      expect(new URL(refused.location, APP).searchParams.get('error')).toBe('SIGNUP_DISABLED');

      // The owner who closed the door first still gets in through the provider.
      idp.next = { accountId: 'late' };
      const owner = await ssoSignIn(t);
      expect(await adminMe(owner.cookie ?? '')).toEqual({ admin: true });
    } finally {
      await setInstanceSettings(t.db, { signupEnabled: true });
    }
  });
});
