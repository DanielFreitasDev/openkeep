import { createHash, randomUUID } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

/**
 * Connecting an MCP client the way claude.ai does it, through the browser:
 * dynamic registration, the authorize redirect, sign-in, OpenKeep's own
 * consent screen and the callback — then the connected-apps list.
 *
 * The callback host does not exist; the browser's request to it is answered
 * here, which is also how the test reads the code the client would receive.
 */
test.use({
  extraHTTPHeaders: {
    'x-forwarded-for': `10.11.${(Math.random() * 255) | 0}.${(Math.random() * 254 + 1) | 0}`,
  },
});

const CALLBACK = 'https://connector.example/oauth/callback';
const VERIFIER = 'e2e-verifier-e2e-verifier-e2e-verifier-e2e-verifier';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const PASSWORD = 'password-123';

/**
 * Registration and the token exchange come from the client, not the browser:
 * the `request` fixture carries no session cookie, just like claude.ai's
 * servers. (Better Auth refuses a cookie-bearing POST without an Origin.)
 */
async function registerClient(request: APIRequestContext, name: string): Promise<string> {
  const res = await request.post('/api/auth/oauth2/register', {
    data: { client_name: name, redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none' },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).client_id as string;
}

function authorizeUrl(clientId: string, apiBase: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: CALLBACK,
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    scope: 'openid offline_access',
    resource: `${apiBase}/api/mcp`,
    state: 'e2e-state',
  });
  return `/api/auth/oauth2/authorize?${params}`;
}

/** Answers the callback request and resolves with the URL the browser was sent to. */
function captureCallback(page: Page): Promise<URL> {
  return new Promise((resolve) => {
    void page.route(`${CALLBACK}**`, async (route) => {
      resolve(new URL(route.request().url()));
      await route.fulfill({ status: 200, contentType: 'text/plain', body: 'connected' });
    });
  });
}

test('connect a client: sign in, consent, callback, then disconnect it', async ({
  page,
  request,
  baseURL,
}) => {
  const email = `e2e-oauth-${randomUUID().slice(0, 12)}@example.com`;
  const signUp = await page.request.post('/api/auth/sign-up/email', {
    data: { email, password: PASSWORD, name: 'Connector Owner' },
  });
  expect(signUp.ok()).toBeTruthy();
  await page.context().clearCookies();

  const clientId = await registerClient(request, 'E2E Assistant');
  const callback = captureCallback(page);

  // Signed out: the provider sends the browser to OpenKeep's sign-in.
  await page.goto(authorizeUrl(clientId, baseURL ?? ''));
  await expect(page).toHaveURL(/\/login\?.*sig=/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  // Signing in resumes the authorization, which always asks for consent.
  await expect(page).toHaveURL(/\/oauth\/consent\?/);
  await expect(page.getByRole('heading', { name: /E2E Assistant/ })).toBeVisible();
  await expect(page.getByText('OpenKeep has not verified this app')).toBeVisible();
  await expect(page.getByText('connector.example')).toBeVisible();
  await page.getByRole('button', { name: 'Allow' }).click();

  const landed = await callback;
  expect(landed.searchParams.get('state')).toBe('e2e-state');
  const code = landed.searchParams.get('code');
  expect(code).toBeTruthy();
  // The browser is there before the test takes it anywhere else.
  await expect(page.getByText('connected')).toBeVisible();

  const token = await request.post('/api/auth/oauth2/token', {
    form: {
      grant_type: 'authorization_code',
      code: code ?? '',
      redirect_uri: CALLBACK,
      client_id: clientId,
      code_verifier: VERIFIER,
    },
  });
  expect(token.status()).toBe(200);
  const accessToken = (await token.json()).access_token as string;
  const notes = await request.get('/api/notes', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  expect(notes.status()).toBe(200);

  // The connector shows up beside the API tokens and can be cut off there.
  await page.goto('/');
  await page.getByRole('button', { name: 'OpenKeep account' }).click();
  await page.getByRole('menuitem', { name: 'API tokens' }).click();
  const row = page.getByRole('listitem').filter({ hasText: 'E2E Assistant' });
  await expect(row).toContainText('connector.example');
  await row.getByRole('button', { name: 'Disconnect' }).click();
  await row.getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByText('E2E Assistant')).toHaveCount(0);

  const after = await request.get('/api/notes', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  expect(after.status()).toBe(401);
});

test('denying consent sends the client access_denied', async ({ page, request, baseURL }) => {
  const email = `e2e-oauth-${randomUUID().slice(0, 12)}@example.com`;
  const signUp = await page.request.post('/api/auth/sign-up/email', {
    data: { email, password: PASSWORD, name: 'Careful Owner' },
  });
  expect(signUp.ok()).toBeTruthy();

  const clientId = await registerClient(request, 'Unwanted Assistant');
  const callback = captureCallback(page);
  // Already signed in: straight to the consent screen.
  await page.goto(authorizeUrl(clientId, baseURL ?? ''));
  await expect(page.getByText('OpenKeep has not verified this app')).toBeVisible();
  await page.getByRole('button', { name: 'Deny' }).click();

  const landed = await callback;
  expect(landed.searchParams.get('error')).toBe('access_denied');
  expect(landed.searchParams.get('code')).toBeNull();
});
