import { createHmac } from 'node:crypto';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { signUpFreshUser } from './helpers.js';

/**
 * Passkeys and 2-Step Verification through the Security dialog and the login
 * page. Passkeys use Chromium's virtual authenticator (CDP WebAuthn domain),
 * so the real WebAuthn ceremonies run; TOTP codes are computed here from the
 * key the dialog shows, as an authenticator app would.
 */
/**
 * Every test here makes a run of /api/auth POSTs (10/min/IP), so each one
 * comes from its own address — trustProxy honors X-Forwarded-For in dev.
 */
async function newAddress(context: BrowserContext) {
  await context.setExtraHTTPHeaders({
    'x-forwarded-for': `10.12.${(Math.random() * 255) | 0}.${(Math.random() * 254 + 1) | 0}`,
  });
}

test.beforeEach(async ({ context }) => {
  await newAddress(context);
});

const PASSWORD = 'password-123';

function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of input.replace(/=+$/, '').toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** RFC 6238: SHA-1, 30-second steps, six digits. */
function totp(secret: string, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function openSecurity(page: Page) {
  await page.getByRole('button', { name: 'OpenKeep account' }).click();
  await page.getByRole('menuitem', { name: 'Security' }).click();
  return page.getByRole('dialog', { name: 'Security' });
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'OpenKeep account' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

async function signInWithPassword(page: Page, email: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function addVirtualAuthenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, authenticatorId };
}

test('add, rename, sign in with and remove a passkey', async ({ page, context }) => {
  const { cdp, authenticatorId } = await addVirtualAuthenticator(page);
  const email = await signUpFreshUser(context, 'Passkey Person');
  await page.goto('/');

  const dialog = await openSecurity(page);
  await expect(dialog.getByText('No passkeys yet.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Passkey added.');
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
  expect(credentials).toHaveLength(1);

  await dialog.getByRole('button', { name: 'Rename Passkey' }).click();
  const name = dialog.getByLabel('Passkey name');
  await name.fill('Work laptop');
  await name.press('Enter');
  await expect(dialog.getByRole('listitem')).toContainText('Work laptop');
  await dialog.getByRole('button', { name: 'Done' }).click();

  // Signed out, the passkey alone gets back in — no email, no password.
  await signOut(page);
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await page.getByRole('button', { name: 'OpenKeep account' }).click();
  await expect(page.getByText(email)).toBeVisible();
  await page.keyboard.press('Escape');

  const again = await openSecurity(page);
  await again.getByRole('button', { name: 'Remove Work laptop' }).click();
  await again.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(again.getByText('No passkeys yet.')).toBeVisible();
  await expect(again.getByRole('status')).toHaveText('Passkey removed.');

  // A removed passkey no longer opens the account.
  await again.getByRole('button', { name: 'Done' }).click();
  await signOut(page);
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    "Couldn't sign in with that passkey. Try again or use your password.",
  );
  await expect(page.getByLabel('Take a note…')).toHaveCount(0);
});

test('cancelling a passkey ceremony leaves things as they were, and says so', async ({
  page,
  context,
}) => {
  await addVirtualAuthenticator(page);
  await signUpFreshUser(context, 'Hesitant Person');
  // What the browser throws when its passkey sheet is dismissed. (No DOM lib
  // in this workspace's tsconfig, hence the structural cast.)
  await page.addInitScript(() => {
    const cancel = () =>
      Promise.reject(new DOMException('The operation was cancelled.', 'NotAllowedError'));
    const { credentials } = navigator as unknown as { credentials: object };
    Object.defineProperty(credentials, 'create', { value: cancel });
    Object.defineProperty(credentials, 'get', { value: cancel });
  });
  await page.goto('/');

  const dialog = await openSecurity(page);
  await dialog.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(dialog.getByRole('status')).toHaveText(
    'Passkey setup was cancelled or timed out. Nothing was added.',
  );
  await expect(dialog.getByText('No passkeys yet.')).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Add a passkey' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Done' }).click();

  await signOut(page);
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page.getByRole('status')).toHaveText('Passkey sign-in was cancelled or timed out.');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
});

test('2-Step Verification: turn on, challenge, backup code, new codes, turn off', async ({
  page,
  context,
}) => {
  const email = await signUpFreshUser(context, 'Careful Person');
  await page.goto('/');

  // --- turn on: password, scan, confirm with a code
  let dialog = await openSecurity(page);
  await expect(dialog.getByText('Off', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await dialog.getByLabel('Enter your password to continue').fill('not-my-password');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Wrong password. Try again.');
  await dialog.getByLabel('Enter your password to continue').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Continue' }).click();

  await expect(
    dialog.getByRole('img', { name: 'QR code for your authenticator app' }),
  ).toBeVisible();
  const secret = (await dialog.locator('code').textContent()) ?? '';
  expect(secret).toMatch(/^[A-Z2-7]+=*$/);
  await dialog.getByLabel('6-digit code').fill(totp(secret));
  await dialog.getByRole('button', { name: 'Verify' }).click();

  await expect(dialog.getByText('Save your backup codes')).toBeVisible();
  const codes = await dialog.locator('ul.font-mono li').allTextContents();
  expect(codes).toHaveLength(10);
  await dialog.getByRole('button', { name: 'I saved them' }).click();
  await expect(dialog.getByText('On', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();

  // --- the password alone is no longer enough
  await newAddress(context);
  await signOut(page);
  await signInWithPassword(page, email);
  await expect(page.getByRole('heading', { name: '2-Step Verification' })).toBeVisible();
  await page
    .getByLabel('Code', { exact: true })
    .fill('000000' === totp(secret) ? '111111' : '000000');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong code. Try again.');
  await page.getByLabel('Code', { exact: true }).fill(totp(secret));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByLabel('Take a note…')).toBeVisible();

  // --- recovery with a backup code
  await newAddress(context);
  await signOut(page);
  await signInWithPassword(page, email);
  await page.getByRole('button', { name: 'Use a backup code' }).click();
  await page.getByLabel('Backup code').fill(codes[0] ?? '');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByLabel('Take a note…')).toBeVisible();

  // --- new backup codes need the password and replace the old ones
  await newAddress(context);
  dialog = await openSecurity(page);
  await dialog.getByRole('button', { name: 'Get new backup codes' }).click();
  await dialog.getByLabel('Enter your password to continue').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByText('Save your backup codes')).toBeVisible();
  const fresh = await dialog.locator('ul.font-mono li').allTextContents();
  expect(fresh).toHaveLength(10);
  expect(fresh).not.toContain(codes[1]);
  await dialog.getByRole('button', { name: 'I saved them' }).click();

  // --- turn off, with the password
  await newAddress(context);
  await dialog.getByRole('button', { name: 'Turn off' }).click();
  await dialog.getByLabel('Enter your password to continue').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Turn off' }).click();
  await expect(dialog.getByText('Off', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();

  await signOut(page);
  await signInWithPassword(page, email);
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('a trusted device skips the code next time', async ({ page, context }) => {
  const email = await signUpFreshUser(context, 'Trusting Person');
  await page.goto('/');
  const dialog = await openSecurity(page);
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await dialog.getByLabel('Enter your password to continue').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Continue' }).click();
  const secret = (await dialog.locator('code').textContent()) ?? '';
  await dialog.getByLabel('6-digit code').fill(totp(secret));
  await dialog.getByRole('button', { name: 'Verify' }).click();
  await dialog.getByRole('button', { name: 'I saved them' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();

  await signOut(page);
  await signInWithPassword(page, email);
  await page.getByLabel('Code', { exact: true }).fill(totp(secret));
  await page.getByLabel("Don't ask again on this device").check();
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByLabel('Take a note…')).toBeVisible();

  await signOut(page);
  await signInWithPassword(page, email);
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});
