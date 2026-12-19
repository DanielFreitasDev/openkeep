import { expect, test } from '@playwright/test';
import { signUpFreshUser } from './helpers.js';

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test("Refresh runs Keep's sequence: a spinner, a cloud with a tick, the arrow again", async ({
  page,
}) => {
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await refresh.click();
  await page.mouse.move(0, 400);

  // The arrow fades out as Keep's ring spinner turns in its place…
  await expect(page.locator('.keep-spinner')).toBeVisible();
  await expect(refresh).toHaveCSS('opacity', '0');
  // …then the sync lands: a cloud with a tick, at the header's 54%…
  await expect(page.locator('[data-sync-cloud]')).toHaveCSS('opacity', '0.54');
  // …and the arrow comes back, ready for the next sync.
  await expect(refresh).toHaveCSS('opacity', '0.54', { timeout: 5000 });
  await expect(page.locator('.keep-spinner')).toHaveCount(0);
  await expect(page.locator('[data-sync-cloud]')).toHaveCSS('opacity', '0');
});
