import { expect, type Page, test } from '@playwright/test';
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

/** The opacity the element shows at, its own times that of each ancestor up to the card's wrapper. */
async function shownOpacity(page: Page, title: string, name: string) {
  return cardRootByTitle(page, title)
    .getByRole('button', { name, exact: true })
    .evaluate((el) => {
      type Box = { parentElement: Box | null; hasAttribute(name: string): boolean };
      const win = globalThis as unknown as { getComputedStyle(n: Box): { opacity: string } };
      let shown = 1;
      for (
        let n = el as unknown as Box | null;
        n && !n.hasAttribute('data-note-id');
        n = n.parentElement
      ) {
        shown *= Number(win.getComputedStyle(n).opacity);
      }
      return Math.round(shown * 100) / 100;
    });
}

test('closing the note hands the focus back to the whole card, which shows its actions and no ring (Keep)', async ({
  page,
}) => {
  await composeNote(page, { title: 'Back to card', body: 'focus returns here' });
  await cardByTitle(page, 'Back to card').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.mouse.move(1270, 700);

  // The focused element is the card's own box: Keep focuses the card itself.
  const open = cardByTitle(page, 'Back to card');
  await expect(open).toBeFocused();
  const card = cardRootByTitle(page, 'Back to card').locator('> div').first();
  const [openBox, cardBox] = [await open.boundingBox(), await card.boundingBox()];
  expect(openBox).toEqual(cardBox);
  // Keep draws no ring around the focused card, light or dark: it shows the
  // card's actions, as a hover does, without the hover's shadow.
  for (const el of [open, card]) {
    await expect(el).toHaveCSS('box-shadow', 'none');
    await expect(el).toHaveCSS('outline-style', 'none');
  }
  await expect(cardRootByTitle(page, 'Back to card')).toHaveCSS('box-shadow', 'none');
  await expect.poll(() => shownOpacity(page, 'Back to card', 'Select note')).toBe(1);
  await expect.poll(() => shownOpacity(page, 'Back to card', 'Pin')).toBe(0.38);
  await expect.poll(() => shownOpacity(page, 'Back to card', 'Archive')).toBe(0.71);

  // Closed with the pointer, the same: Keep's card shows its actions while it
  // holds the focus, however the focus got there.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.mouse.move(1270, 700);
  await expect(open).toBeFocused();
  await expect.poll(() => shownOpacity(page, 'Back to card', 'Archive')).toBe(0.71);

  // Elsewhere, they hide again.
  await page.getByRole('button', { name: 'Settings' }).focus();
  await expect.poll(() => shownOpacity(page, 'Back to card', 'Archive')).toBe(0);

  // A fresh load still starts in the composer.
  await page.reload();
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await expect(open).not.toBeFocused();
});
