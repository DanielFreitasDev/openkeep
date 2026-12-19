import { expect, test } from '@playwright/test';
import { cardByTitle, composeNote, enableExtras, signUpFreshUser } from './helpers.js';

/**
 * The keys Keep lists in its shortcuts dialog that OpenKeep had no binding
 * for, and the dialog itself.
 */
test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('Ctrl+O / Ctrl+P walk a list while typing; with Shift they move the item', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Keys');
  for (const [i, text] of ['Alpha', 'Bravo', 'Charlie'].entries()) {
    const row = page.getByRole('textbox', { name: 'List item' }).last();
    await row.fill(text);
    if (i < 2) await row.press('Enter');
  }
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await cardByTitle(page, 'Keys').click();
  const items = page.getByRole('dialog').getByRole('textbox', { name: 'List item' });
  await expect(items).toHaveCount(3);
  await items.nth(0).click();
  await page.keyboard.press('Control+o');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('Control+o');
  await expect(items.nth(2)).toBeFocused();
  await page.keyboard.press('Control+p');
  await expect(items.nth(1)).toBeFocused();

  // Ctrl+Shift+P moves Bravo down, Ctrl+Shift+O back up; the caret stays with it.
  await page.keyboard.press('Control+Shift+p');
  await expect(items.nth(2)).toHaveValue('Bravo');
  await expect(items.nth(2)).toBeFocused();
  await page.keyboard.press('Control+Shift+o');
  await expect(items.nth(1)).toHaveValue('Bravo');
});

test('Ctrl+Shift+9 turns a note into a list, as Ctrl+Shift+8 does', async ({ page }) => {
  await composeNote(page, { title: 'Turn me', body: 'one line' });
  await cardByTitle(page, 'Turn me').click();
  await page.getByRole('dialog').locator('.tiptap').click();
  await page.keyboard.press('Control+Shift+9');
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'List item' })).toHaveCount(1);
});

test('Ctrl+\\ clears the formatting, and Alt+F10 reaches the toolbar', async ({ page }) => {
  await composeNote(page, { title: 'Plain', body: 'make me plain' });
  await cardByTitle(page, 'Plain').click();
  const body = page.getByRole('dialog').locator('.tiptap');
  await body.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  await expect(body.locator('strong')).toHaveCount(1);
  await page.keyboard.press('Control+\\');
  await expect(body.locator('strong')).toHaveCount(0);

  await page.keyboard.press('Alt+F10');
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Formatting options' }),
  ).toBeFocused();
});

test('@ sends feedback the way the gear menu does', async ({ context, page }) => {
  await context.route('https://github.com/**', (route) =>
    route.fulfill({ status: 200, body: 'ok' }),
  );
  // Off any field: in one, @ is just a character.
  await page.getByRole('button', { name: 'Refresh' }).focus();
  const popup = context.waitForEvent('page');
  await page.keyboard.press('Shift+Digit2');
  expect((await popup).url()).toContain('github.com/DanielFreitasDev/openKeep/issues');
});

test("Keep's shortcuts dialog closes from its cross; extras add a section", async ({
  context,
  page,
}) => {
  await page.getByRole('button', { name: 'Refresh' }).focus();
  await page.keyboard.press('Shift+Slash');
  const dialog = page.getByRole('dialog');
  for (const section of ['Navigation', 'Application', 'Actions', 'Editor']) {
    await expect(dialog.getByText(section, { exact: true })).toBeVisible();
  }
  await expect(dialog.getByText('OpenKeep extras', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);

  await enableExtras(context);
  await page.reload();
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await page.getByRole('button', { name: 'Refresh' }).focus();
  await page.keyboard.press('Shift+Slash');
  await expect(
    page.getByRole('dialog').getByText('OpenKeep extras', { exact: true }),
  ).toBeVisible();
});
