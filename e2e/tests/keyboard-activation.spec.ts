import { expect, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, composeNote, signUpFreshUser } from './helpers.js';

/**
 * Enter belongs to the focused control. The grid binds a bare Enter to "open the
 * focused note", and the shortcut manager used to claim it everywhere outside a text
 * field, so a keyboard user could not follow a link or press a button with Enter.
 */
test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('Enter follows a focused sidebar link', async ({ page }) => {
  await page.getByRole('link', { name: 'Archive' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/#archive$/);
});

test('j then Enter still opens the focused note', async ({ page }) => {
  await composeNote(page, { title: 'Keyboard pick', body: 'opened with j and Enter' });
  // Empty board, right of the single card: (5, 300) used to land on the drawer's
  // Trash link and navigate away from the note.
  await page.mouse.click(1100, 650);
  await page.keyboard.press('j');
  await expect(cardByTitle(page, 'Keyboard pick')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('Enter presses a focused button', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Enable dark theme' })).toBeVisible();
});

test('closing the note hands the focus back to the whole card, ring and all (Keep)', async ({
  page,
}) => {
  await composeNote(page, { title: 'Back to card', body: 'focus returns here' });
  await cardByTitle(page, 'Back to card').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The focused element is the card's own box: Keep focuses the card itself.
  const open = cardByTitle(page, 'Back to card');
  await expect(open).toBeFocused();
  const card = cardRootByTitle(page, 'Back to card').locator('> div').first();
  const [openBox, cardBox] = [await open.boundingBox(), await card.boundingBox()];
  expect(openBox).toEqual(cardBox);
  await expect(open).toHaveCSS('border-radius', '8px');
  // Closed from the keyboard, the ring shows.
  await expect(open).not.toHaveCSS('box-shadow', 'none');

  // A fresh load still starts in the composer.
  await page.reload();
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await expect(open).not.toBeFocused();
});
