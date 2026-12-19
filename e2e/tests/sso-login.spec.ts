import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

/**
 * The login page's side of "Continue with <provider>". The redirect dance with
 * a real OpenID Connect provider is covered by the server's integration tests
 * (apps/server/test/integration/oidc.test.ts); here the instance metadata is
 * answered by the test, so the page can be shown configured for SSO whatever
 * the dev server's environment says.
 */
async function withSso(page: Page, overrides: Record<string, unknown> = {}) {
  // A whole answer rather than a patched pass-through: a test that ends while
  // the real request is in flight would otherwise fail on a disposed response.
  await page.route('**/api/meta', (route) =>
    route.fulfill({
      json: {
        oauth: { google: false, github: false, oidc: 'Authentik' },
        passwordReset: false,
        passwordSignupEnabled: true,
        trashRetentionDays: 7,
        signupEnabled: true,
        ...overrides,
      },
    }),
  );
}

test('offers the identity provider under its own label', async ({ page }) => {
  await withSso(page);
  await page.goto('/login');
  const button = page.getByRole('button', { name: 'Continue with Authentik' });
  await expect(button).toBeVisible();

  // Pressing it asks the API to start the provider's sign-in with a way back.
  const started = page.waitForRequest('**/api/auth/sign-in/social');
  await page.route('**/api/auth/sign-in/social', (route) =>
    route.fulfill({ status: 200, json: { url: '/login', redirect: false } }),
  );
  await button.click();
  const body = (await started).postDataJSON();
  expect(body).toMatchObject({ provider: 'oidc' });
  expect(body.errorCallbackURL).toMatch(/\/login$/);
});

test('says plainly when the person cancelled at the provider', async ({ page }) => {
  await withSso(page);
  await page.goto('/login?error=access_denied');
  await expect(page.getByRole('alert')).toHaveText('Sign-in was cancelled.');
});

test('explains an email that already has a password account', async ({ page }) => {
  await withSso(page);
  await page.goto('/login?error=account_not_linked');
  await expect(page.getByRole('alert')).toHaveText(
    'An account with this email already exists. Sign in with your password instead.',
  );
});

test('reports a provider that cannot be reached', async ({ page }) => {
  await withSso(page);
  await page.route('**/api/auth/sign-in/social', (route) =>
    route.fulfill({
      status: 404,
      json: { message: 'Provider not found', code: 'PROVIDER_NOT_FOUND' },
    }),
  );
  await page.goto('/login');
  await page.getByRole('button', { name: 'Continue with Authentik' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    "Authentik can't be reached right now. Try again later.",
  );
});

test('points newcomers at the provider when password sign-up is off', async ({ page }) => {
  await withSso(page, { passwordSignupEnabled: false });
  await page.goto('/login');
  await expect(
    page.getByText('New here? Continue with Authentik to create your account.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create one' })).toHaveCount(0);
});
