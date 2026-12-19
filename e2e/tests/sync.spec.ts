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

test('the cloud holds 1.53s before the arrow comes back (Keep: 1.50–1.52s)', async ({ page }) => {
  // Keep's indicator, measured over 5 runs (2026-12-19, refresh-timeline-pt.json):
  // the cloud fade starts once the sync lands, and the arrow's fade back
  // starts 1500–1517ms after it. The app's timers run on a fake clock here.
  await page.clock.install();
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await refresh.click();
  await page.mouse.move(0, 400);
  const cloud = page.locator('[data-sync-cloud]');
  await expect(page.locator('.keep-spinner')).toBeVisible();
  // Step the fake clock 10ms at a time until the sync lands and the cloud
  // shows (the spinner is held to 900ms, Keep's own sync time).
  // (Read off the class, not the computed opacity: the fade itself runs on
  // the real clock.)
  const cloudShown = `document.querySelector('[data-sync-cloud]').classList.contains('opacity-54')`;
  await expect
    .poll(async () => {
      await page.clock.runFor(10);
      return page.evaluate(cloudShown);
    })
    .toBe(true);
  // From that step, the arrow comes back 1530ms later: not at 1510…
  await page.clock.runFor(1510);
  await expect(refresh).toHaveCSS('opacity', '0');
  // …but by 1540.
  await page.clock.runFor(30);
  await expect(refresh).toHaveCSS('opacity', '0.54');
  await expect(cloud).toHaveCSS('opacity', '0');
});
