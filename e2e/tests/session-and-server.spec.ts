import { randomInt } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardRootByTitle,
  composeNote,
  openNoteCard,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';
import { offlineSnackbar, serverNote } from './local-data.js';

/**
 * The two ways the server can stop answering for a page that is open, and what
 * Keep says about each: it can't connect, or you have been signed out (its
 * script, 2026-12-22; MATRIX OFF-13, SESS-01). Nothing written is lost in either.
 */

const standing = (page: Page) => page.locator('[data-snackbars] output').last();
const pin = (page: Page, title: string) =>
  cardRootByTitle(page, title).getByRole('button', { name: 'Pin', exact: true });

test('a server that does not answer is not "offline": it can be tried again, and comes back alone', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await composeNote(page, { title: 'Kept', body: 'words' });
  await expect.poll(async () => (await serverNote(context, 'Kept'))?.title).toBe('Kept');

  await page.route('**/api/**', (route) => route.abort());
  await cardRootByTitle(page, 'Kept').hover();
  await pin(page, 'Kept').click();
  // The lost request is sent again for seven seconds before it is the server's fault.
  await expect(standing(page)).toContainText('Can’t connect right now. Try again later.', {
    timeout: 15_000,
  });
  await expect(standing(page).getByRole('button', { name: 'Reload' })).toBeVisible();
  await expect(offlineSnackbar(page)).toHaveCount(0);
  // Refresh gives its place to a picture of the trouble; the page is locked as when offline.
  await expect(page.getByTestId('sync-problem')).toHaveCSS('opacity', '0.54');
  await expect(page.getByRole('button', { name: 'Refresh' })).toHaveCount(0);
  await cardRootByTitle(page, 'Kept').hover();
  await expect(
    cardRootByTitle(page, 'Kept').getByRole('button', { name: 'Archive', exact: true }),
  ).toHaveAttribute('aria-disabled', 'true');

  await page.unroute('**/api/**');
  await expect(page.locator('[data-snackbars] output')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();
  await expect
    .poll(async () => ((await serverNote(context, 'Kept')) as { pinned?: boolean })?.pinned)
    .toBe(true);
});

test('signed out elsewhere: the page says so, and what was typed is sent after signing in again', async ({
  context,
  page,
}) => {
  const email = await signUpFreshUser(context);
  await page.goto('/');
  await composeNote(page, { title: 'Draft', body: 'before' });
  await expect.poll(async () => (await serverNote(context, 'Draft'))?.title).toBe('Draft');

  await context.clearCookies();
  await openNoteCard(page, 'Draft');
  const dialog = await settledEditor(page);
  await dialog.locator('.tiptap').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' and after');

  const notice = page.getByRole('alertdialog');
  await expect(notice).toContainText('You’ve been signed out.');
  await expect(notice).toContainText(
    'Please reload the page to sign in again and continue working.',
  );
  // It is the only thing left to do: Escape does not take it away.
  await page.keyboard.press('Escape');
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Reload' }).click();

  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.route('**/api/auth/**', (route) =>
    route.continue({
      headers: {
        ...route.request().headers(),
        // An address of its own keeps the sign-in rate limit out of test runs.
        'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`,
      },
    }),
  );
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('password-123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  // Back on the note that was open, as it was left.
  await expect(page.getByRole('dialog').locator('.tiptap')).toHaveText('before and after');
  await expect
    .poll(async () => (await serverNote(context, 'Draft'))?.bodyHtml)
    .toContain('before and after');
});
