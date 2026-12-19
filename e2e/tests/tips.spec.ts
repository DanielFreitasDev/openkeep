import { expect, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, composeNote, signUpFreshUser } from './helpers.js';

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context, 'Tips User', { tips: true });
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test("Keep's dark-theme card waits on the board until it is dismissed", async ({ page }) => {
  await composeNote(page, { title: 'First', body: 'note' });
  const promo = page.getByRole('region', { name: 'Dark theme is here' });
  await expect(promo).toBeVisible();

  await promo.getByRole('button', { name: 'Got it' }).click();
  await expect(promo).toHaveCount(0);
  await page.reload();
  await expect(cardByTitle(page, 'First')).toBeVisible();
  await expect(promo).toHaveCount(0);
});

test('"Turn it on" switches to the dark theme and retires the card for good', async ({ page }) => {
  await composeNote(page, { title: 'First', body: 'note' });
  const promo = page.getByRole('region', { name: 'Dark theme is here' });
  await promo.getByRole('button', { name: 'Turn it on' }).click();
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

// Keep's wording, read off keep.google.com in English (2026-12-19).
const INDENT_TIP = 'To indent, drag the items on your list or use the shortcut CTRL + ].';

test("a list note shows Keep's indent tip until it is dismissed", async ({ page }) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Groceries');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('Milk');
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('Eggs');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await cardByTitle(page, 'Groceries').click();
  const dialog = page.getByRole('dialog');
  const tip = dialog.getByText(INDENT_TIP);
  await expect(tip).toBeVisible();
  await dialog.getByRole('button', { name: 'Got it' }).click();
  await expect(tip).toHaveCount(0);
  await page.keyboard.press('Escape');

  await cardRootByTitle(page, 'Groceries').click();
  await expect(page.getByRole('dialog').getByText('Milk')).toBeVisible();
  await expect(tip).toHaveCount(0);
});

// Measured on Keep: the tip needs a second row. One item never shows it, in
// the composer or in the open note; Enter in that item brings it up at once,
// while the new row is still empty, and it stays even when that row goes.
test('the indent tip waits for a second row, in the composer and in the note', async ({ page }) => {
  await page.getByRole('button', { name: 'New list' }).click();
  const composer = page.locator('main');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('Only');
  await expect(composer.getByText(INDENT_TIP)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(composer.getByText(INDENT_TIP)).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(page.getByRole('textbox', { name: 'List item' })).toHaveCount(1);
  await expect(composer.getByText(INDENT_TIP)).toBeVisible();
  await page.getByLabel('Title', { exact: true }).fill('Single');
  await composer.getByRole('button', { name: 'Close' }).click();

  await cardByTitle(page, 'Single').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Only')).toBeVisible();
  await expect(dialog.getByText(INDENT_TIP)).toHaveCount(0);
});
