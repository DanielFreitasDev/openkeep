import { expect, type Page, test } from '@playwright/test';
import { signUpFreshUser } from './helpers.js';

/**
 * A phone on its side, installed as an app: the notch sits on the left or the
 * right, and env(safe-area-inset-*) says by how much. Chromium can fake the
 * insets through the DevTools protocol, so the bars are checked against them.
 */
test.use({ viewport: { width: 844, height: 390 } });

async function landscapeNotch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', {
    insets: { left: 47, right: 47, top: 0, bottom: 21 },
  });
}

const leftOf = async (page: Page, name: string) =>
  (await page.getByRole('button', { name, exact: true }).first().boundingBox())?.x ?? -1;

test('the top bar and the drawing header keep their controls clear of a side notch', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  const menuBefore = await leftOf(page, 'Main menu');

  await landscapeNotch(page);
  await expect.poll(() => leftOf(page, 'Main menu')).toBeGreaterThanOrEqual(47);
  expect(await leftOf(page, 'Main menu')).toBe(menuBefore + 47);
  const settings = await page.getByRole('button', { name: 'Settings' }).boundingBox();
  expect((settings?.x ?? 0) + (settings?.width ?? 0)).toBeLessThanOrEqual(844 - 47);

  await page.getByRole('button', { name: 'New note with drawing' }).click();
  const back = page.getByRole('button', { name: 'Back', exact: true });
  await expect(back).toBeVisible();
  expect((await back.boundingBox())?.x ?? 0).toBeGreaterThanOrEqual(47);
});
