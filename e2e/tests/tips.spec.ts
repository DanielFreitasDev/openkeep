import { expect, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, composeNote, signUpFreshUser } from './helpers.js';

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context, 'Tips User', { tips: true });
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test("Keep's dark-theme card waits on the board until it is dismissed", async ({ page }) => {
  await composeNote(page, { title: 'First', body: 'note' });
  const promo = page.getByRole('region', { name: 'Dark theme is available' });
  await expect(promo).toBeVisible();

  await promo.getByRole('button', { name: 'Got it' }).click();
  await expect(promo).toHaveCount(0);
  await page.reload();
  await expect(cardByTitle(page, 'First')).toBeVisible();
  await expect(promo).toHaveCount(0);
});

test('"Turn on" switches to the dark theme and retires the card for good', async ({ page }) => {
  await composeNote(page, { title: 'First', body: 'note' });
  const promo = page.getByRole('region', { name: 'Dark theme is available' });
  await promo.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(promo).toHaveCount(0);

  // Back to light: Keep offers the card only to accounts that never used dark.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Disable dark theme' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await page.reload();
  await expect(cardByTitle(page, 'First')).toBeVisible();
  await expect(promo).toHaveCount(0);
});

test("a list note shows Keep's indent tip until it is dismissed", async ({ page }) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Groceries');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('Milk');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await cardByTitle(page, 'Groceries').click();
  const dialog = page.getByRole('dialog');
  const tip = dialog.getByText('To indent, drag your list items or use the CTRL + ] shortcut.');
  await expect(tip).toBeVisible();
  await dialog.getByRole('button', { name: 'Got it' }).click();
  await expect(tip).toHaveCount(0);
  await page.keyboard.press('Escape');

  await cardRootByTitle(page, 'Groceries').click();
  await expect(page.getByRole('dialog').getByText('Milk')).toBeVisible();
  await expect(tip).toHaveCount(0);
});
