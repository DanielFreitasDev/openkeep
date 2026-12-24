import type { APIRequestContext } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { cardByTitle, enableExtras, signUpFreshUser } from './helpers.js';
import { EMAIL_ENV } from './inbound-email-env.js';

let email = '';

test.beforeEach(async ({ context }) => {
  email = await signUpFreshUser(context);
});

async function openEmailToNote(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'OpenKeep account' }).click();
  await page.getByRole('menuitem', { name: 'Email to note' }).click();
  const dialog = page.getByRole('dialog', { name: 'Email to note' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** What a mail provider's webhook does: POST the raw message, say who it was for. */
function deliver(
  request: APIRequestContext,
  to: string,
  { from, subject, id }: { from: string; subject: string; id: string },
) {
  const raw = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Message-ID: <${id}@example.org>`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Written in an email client.',
    '',
  ].join('\r\n');
  return request.post('/api/inbound/email', {
    headers: {
      'content-type': 'message/rfc822',
      authorization: `Bearer ${EMAIL_ENV.INBOUND_EMAIL_HTTP_SECRET}`,
      'x-envelope-to': to,
    },
    data: Buffer.from(raw),
  });
}

test('Email to note is an OpenKeep extra: absent until the switch is on', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await page.getByRole('button', { name: 'OpenKeep account' }).click();
  await expect(page.getByRole('menuitem', { name: 'Webhooks' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Email to note' })).toHaveCount(0);
});

test('turn the address on, copy it, receive a note live, rotate it, turn it off', async ({
  context,
  page,
  playwright,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await enableExtras(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();

  const available = await context.request.get('/api/email-to-note');
  expect(
    ((await available.json()) as { available: boolean }).available,
    'the API must run with the INBOUND_EMAIL_* variables of tests/inbound-email-env.ts',
  ).toBe(true);

  const dialog = await openEmailToNote(page);
  await dialog.getByRole('button', { name: 'Create address' }).click();

  const field = dialog.getByLabel('Note address');
  await expect(field).toHaveValue(/^notes\+[a-z2-7]{26}@notes\.example\.test$/);
  const address = await field.inputValue();

  // The secret is masked after the first reveal is hidden, and one click away.
  await dialog.getByRole('button', { name: 'Hide' }).click();
  await expect(field).toHaveValue(/^notes\+•+@notes\.example\.test$/);
  await dialog.getByRole('button', { name: 'Copy address' }).click();
  // Evaluated as source text: this package has no DOM lib.
  expect(await page.evaluate('navigator.clipboard.readText()')).toBe(address);

  // The account's own email is the only sender to begin with.
  await expect(dialog.getByTestId('email-sender')).toHaveText([email]);

  // A second allowed sender: invalid first, then valid.
  const senderField = dialog.getByLabel('Add a sender address');
  await senderField.fill('not an address');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Enter a valid email address.');
  await senderField.fill('Partner@Example.org');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.getByTestId('email-sender')).toHaveText([email, 'partner@example.org']);
  await dialog.getByRole('button', { name: 'Done' }).click();

  // Mail arrives from the allowed sender and the card shows up on the board without a reload.
  const relay = await playwright.request.newContext({ baseURL: new URL(page.url()).origin });
  const accepted = await deliver(relay, address, {
    from: 'partner@example.org',
    subject: 'Groceries for Saturday',
    id: `e2e-${Date.now()}`,
  });
  expect(accepted.status()).toBe(201);
  await expect(cardByTitle(page, 'Groceries for Saturday')).toBeVisible();

  // A stranger is refused and no card appears.
  const refused = await deliver(relay, address, {
    from: 'stranger@example.net',
    subject: 'Not from my list',
    id: `e2e-stranger-${Date.now()}`,
  });
  expect(refused.status()).toBe(403);

  // Rotating retires the address immediately.
  const again = await openEmailToNote(page);
  // The address is masked as the dialog opens: wait for the server's word.
  const rotated = page.waitForResponse(
    (r) => r.url().endsWith('/api/email-to-note') && r.request().method() === 'POST',
  );
  await again.getByRole('button', { name: 'Generate a new address' }).click();
  expect((await rotated).ok()).toBe(true);
  await expect(again.getByLabel('Note address')).not.toHaveValue(address);
  expect(
    (
      await deliver(relay, address, { from: email, subject: 'To the old one', id: 'e2e-old' })
    ).status(),
  ).toBe(404);

  // Turning it off removes the address; the senders stay.
  await again.getByRole('button', { name: 'Turn off' }).click();
  await expect(again.getByRole('button', { name: 'Create address' })).toBeVisible();
  await expect(again.getByTestId('email-sender')).toHaveCount(2);
  await relay.dispose();
});
