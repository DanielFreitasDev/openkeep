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

/**
 * Keep's timing, read off its frames (pt-BR, light, 1440px, three runs each):
 * the drawer eases its width over 150ms on cubic-bezier(0.4, 0, 0.2, 1), both
 * ways, and the page under it takes its new place in the first frame — no
 * transition. The longer "settle" times of those captures were the top bar's
 * refresh spinner and the menu button's tooltip, not the drawer.
 */
test('the drawer eases over 150ms like Keep’s while the page moves at once', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  const main = page.locator('main#main-content');
  await expect(nav).toHaveCSS('transition-property', /width/);
  await expect(nav).toHaveCSS('transition-duration', /^0\.15s/);
  await expect(nav).toHaveCSS('transition-timing-function', /^cubic-bezier\(0\.4, 0, 0\.2, 1\)/);
  await expect(main).toHaveCSS('transition-duration', '0s');

  // Both ways, the page's offset changes in one step, as on Keep.
  const left = async () => (await main.boundingBox())?.x;
  const before = await left();
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.waitForTimeout(20);
  const during = await left();
  expect(during).not.toBe(before);
  await expect.poll(async () => (await nav.boundingBox())?.width).toBe(80);
  expect(await left()).toBe(during);
});

test('with reduced motion the drawer does not animate at all', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  await expect(nav).toHaveCSS('transition-property', 'none');
});
