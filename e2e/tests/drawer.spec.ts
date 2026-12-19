import { expect, test } from '@playwright/test';
import { signUpFreshUser } from './helpers.js';

/**
 * Keep's drawer on a wide window: the main menu folds it to an 80px rail;
 * resting on the rail slides it out over the page after a pause, and each
 * disc names itself in a tooltip while the drawer is not open for good.
 */
test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('the rail slides out only after a pause on it, and folds back at once', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  const width = async () => (await nav.boundingBox())?.width;
  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect.poll(width).toBe(80);

  // A pointer passing over the rail leaves it alone.
  await page.mouse.move(40, 200);
  await page.waitForTimeout(150);
  expect(await width()).toBe(80);
  // Resting there opens it over the page.
  await expect.poll(width).toBe(280);
  await page.mouse.move(900, 600);
  await expect.poll(width).toBe(80);
});

test('rail discs name themselves in a tooltip; the open drawer does not', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  const tooltip = page.getByTestId('tooltip');
  // Open for good: the names are on show, so no tooltip.
  await nav.getByRole('link', { name: 'Reminders' }).hover();
  await page.waitForTimeout(1200);
  await expect(tooltip).toHaveCount(0);

  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect.poll(async () => (await nav.boundingBox())?.width).toBe(80);
  await nav.getByRole('link', { name: 'Reminders' }).hover();
  await expect(tooltip).toHaveText('Reminders');
});

test('the gear menu opens from the left edge of the gear, as in Keep', async ({ page }) => {
  const gear = page.getByRole('button', { name: 'Settings', exact: true });
  await gear.click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const g = await gear.boundingBox();
  const m = await menu.boundingBox();
  // At most nudged by the few pixels it would overhang the window; never
  // flipped to end at the gear's right edge.
  expect(Math.abs((m?.x ?? 0) - (g?.x ?? 0))).toBeLessThanOrEqual(4);
});
