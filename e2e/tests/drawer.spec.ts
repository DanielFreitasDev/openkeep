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

test('the gear menu hangs from the gear\u2019s left edge, or its right one where it does not fit', async ({
  page,
}) => {
  // Keep's English menu is a pixel wider than the room from the gear to the
  // window's edge, and its Portuguese one is not (measured 2026-12-19).
  const gear = page.getByRole('button', { name: 'Settings', exact: true });
  const gap = async (side: 'left' | 'right') => {
    await gear.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const g = await gear.boundingBox();
    const m = await menu.boundingBox();
    if (!g || !m) throw new Error('no box');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    return side === 'left' ? m.x - g.x : m.x + m.width - (g.x + g.width);
  };
  expect(Math.abs(await gap('right'))).toBeLessThanOrEqual(1);
  await page.evaluate(
    `document.querySelector('[aria-label="Settings"]').style.marginRight = '20px'`,
  );
  expect(Math.abs(await gap('left'))).toBeLessThanOrEqual(1);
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
