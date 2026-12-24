import type { TipId } from '@openkeep/shared';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, composeNote, signUpFreshUser } from './helpers.js';

/** The tips this account has already put away. */
async function putAway(context: BrowserContext, page: Page, ...dismissedTips: TipId[]) {
  const res = await context.request.patch('/api/settings', { data: { dismissedTips } });
  expect(res.ok()).toBeTruthy();
  await page.reload();
}

const band = (page: Page) => page.locator('[data-tip-band]');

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

// Keep's band atop an open note: one that is not pinned, on an account that has
// never pinned any (its script, 2026-12-22).
const PIN_TIP = 'Pin your important notes to the top.';

test("an open note shows Keep's pin tip until it is dismissed", async ({ page }) => {
  await composeNote(page, { title: 'Plain', body: 'text' });
  await cardByTitle(page, 'Plain').click();
  const dialog = page.getByRole('dialog', { name: 'Plain' });
  const tip = dialog.getByText(PIN_TIP, { exact: true });
  await expect(tip).toBeVisible();
  // Atop the note: the band ends above the title (polled: the editor grows out of the card).
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await expect
    .poll(async () => {
      const [band, field] = [await tip.boundingBox(), await title.boundingBox()];
      return band && field ? Math.round(field.y - (band.y + band.height)) >= 0 : null;
    })
    .toBe(true);
  // Keep's band covers the editor's 1px edge: the editor's full width from its
  // outer top, with the card's own top edge as a 1px line under it.
  const band = tip.locator('xpath=..');
  await expect
    .poll(async () => {
      const [b, d] = [await band.boundingBox(), await dialog.boundingBox()];
      return b && d ? [b.x - d.x, b.y - d.y, b.width - d.width, b.height] : null;
    })
    .toEqual([0, 0, 0, 51]);
  await expect(band).toHaveCSS('border-bottom-width', '1px');
  await expect(band).toHaveCSS('border-bottom-color', 'rgb(224, 224, 224)');
  await tip.locator('xpath=..').getByRole('button', { name: 'Got it' }).click();
  await expect(tip).toHaveCount(0);
  await page.keyboard.press('Escape');
  // The editor's address goes once its close morph ends; reload after that.
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.reload();
  await cardByTitle(page, 'Plain').click();
  await expect(page.getByRole('dialog', { name: 'Plain' }).getByText('text')).toBeVisible();
  await expect(page.getByText(PIN_TIP)).toHaveCount(0);
});

test('the pin tip stays away from an account that already pins a note', async ({ page }) => {
  await composeNote(page, { title: 'Pinned one', body: 'a' });
  await composeNote(page, { title: 'Other one', body: 'b' });
  await cardRootByTitle(page, 'Pinned one').hover();
  await cardRootByTitle(page, 'Pinned one')
    .getByRole('button', { name: 'Pin', exact: true })
    .click();
  await cardByTitle(page, 'Other one').click();
  await expect(page.getByRole('dialog', { name: 'Other one' }).getByText('b')).toBeVisible();
  await expect(page.getByText(PIN_TIP)).toHaveCount(0);
});

test('a list of one item has nothing to indent, and shows the pin tip', async ({ page }) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('A list');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('one');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
  await cardByTitle(page, 'A list').click();
  await expect(page.getByRole('dialog').getByText('one')).toBeVisible();
  await expect(page.getByText(PIN_TIP, { exact: true })).toBeVisible();

  // Pinning the note leaves the band up (Keep), and retires it for the next one.
  await page.getByRole('dialog').getByRole('button', { name: 'Pin', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Unpin' })).toBeVisible();
  await expect(page.getByText(PIN_TIP, { exact: true })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await composeNote(page, { title: 'Next one', body: 'b' });
  await cardByTitle(page, 'Next one').click();
  await expect(page.getByRole('dialog').getByText('b', { exact: true })).toBeVisible();
  await expect(band(page)).toHaveCount(0);
});

const HASH_TIP = "You can also add labels by typing '#'.";

test('the “#” tip comes with a labelled note, and with a label put on in the note', async ({
  context,
  page,
}) => {
  await context.request.post('/api/labels', { data: { name: 'Trips' } });
  await putAway(context, page, 'dark-theme-promo', 'pin-notes');
  await composeNote(page, { title: 'Bags', body: 'pack' });
  await cardByTitle(page, 'Bags').click();
  const dialog = page.getByRole('dialog', { name: 'Bags' });
  await expect(dialog.getByText('pack')).toBeVisible();
  await expect(band(page)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Add label' }).click();
  await page.getByRole('checkbox', { name: 'Trips' }).check();
  await expect(band(page)).toHaveText(`${HASH_TIP}Got it`);
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // It comes back with the note, under the bar, until it is put away.
  await cardByTitle(page, 'Bags').click();
  await expect(band(page)).toHaveText(`${HASH_TIP}Got it`);
  await expect
    .poll(async () => {
      const [b, bar] = [
        await band(page).boundingBox(),
        await dialog.getByRole('button', { name: 'Close' }).boundingBox(),
      ];
      return b && bar ? b.height === 50 && b.y >= bar.y + bar.height : null;
    })
    .toBe(true);
  await band(page).getByRole('button', { name: 'Got it' }).click();
  await expect(band(page)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await cardByTitle(page, 'Bags').click();
  await expect(dialog.getByText('pack')).toBeVisible();
  await expect(band(page)).toHaveCount(0);
});

const UNDO_TIP = 'You can undo and redo changes with Ctrl+Z and Ctrl+Y.';

test('the undo tip comes with the first change, and a different tip an hour after it', async ({
  context,
  page,
}) => {
  await page.clock.install();
  await putAway(context, page, 'dark-theme-promo', 'pin-notes');
  await composeNote(page, { title: 'Draft', body: 'first' });
  await cardByTitle(page, 'Draft').click();
  const dialog = page.getByRole('dialog', { name: 'Draft' });
  await expect(dialog.locator('.tiptap')).toBeFocused();
  await expect(band(page)).toHaveCount(0);
  await page.keyboard.type(' words');
  await expect(band(page)).toContainText(UNDO_TIP);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Two items would bring the indent tip up, but not on the heels of another.
  await page.getByRole('button', { name: 'New list' }).click();
  await page.keyboard.type('Milk');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Eggs');
  await expect(page.getByRole('textbox', { name: 'List item' })).toHaveText(['Milk', 'Eggs']);
  await expect(band(page)).toHaveCount(0);
  await page.clock.fastForward('01:00:01');
  await page.keyboard.press('Enter');
  await expect(band(page)).toContainText(INDENT_TIP);
});

test('with the pin tip up, Escape closes a menu and leaves the note open', async ({ page }) => {
  await composeNote(page, { title: 'Menu note', body: 'text' });
  await cardByTitle(page, 'Menu note').click();
  const dialog = page.getByRole('dialog', { name: 'Menu note' });
  await expect(dialog.getByText(PIN_TIP, { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(dialog).toBeVisible();
});
