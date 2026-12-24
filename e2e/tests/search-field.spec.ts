import { expect, type Page, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, seedNote, signUpFreshUser } from './helpers.js';

/**
 * Keep's search field: the sheet it stays up on, where its cursor goes and what
 * its × takes away, as read off keep.google.com on 2026-12-23 (MATRIX SRCH-14).
 */
const field = (page: Page) => page.getByRole('textbox', { name: 'Search', exact: true });
const magnifier = (page: Page) =>
  page.locator('header').getByRole('button', { name: 'Search', exact: true });
const clear = (page: Page) => page.getByRole('button', { name: 'Clear search' });
const refresh = (page: Page) => page.getByRole('button', { name: 'Refresh' });
const home = (page: Page) => expect(page).toHaveURL(/\/(#home)?$/);
const searchPage = (page: Page) => expect(page).toHaveURL(/\/#search$/);

/** The field's sheet casts a shadow while it is up. */
async function expectRaised(page: Page, up: boolean) {
  const sheet = field(page).locator('xpath=..');
  if (up) await expect(sheet).not.toHaveCSS('box-shadow', 'none');
  else await expect(sheet).toHaveCSS('box-shadow', 'none');
}
const expectOnPage = (page: Page) =>
  expect.poll(() => page.evaluate('document.activeElement === document.body')).toBe(true);

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  // Two kinds of note, for the search page to have a card of tiles.
  await seedNote(context, { title: 'Pantry', type: 'list', items: [{ text: 'milk' }] });
  await seedNote(context, { title: 'Recipe', bodyHtml: '<p>milk https://example.com</p>' });
  await page.goto('/');
  await expect(cardByTitle(page, 'Recipe')).toBeVisible();
});

test('SRCH-14: the cursor raises the field, but a press, a word, the magnifier or "/" opens the search', async ({
  page,
}) => {
  await field(page).focus();
  await expectRaised(page, true);
  await page.keyboard.press('Tab');
  await expect(magnifier(page)).toBeFocused();
  await expectRaised(page, false);
  await home(page);

  await magnifier(page).click();
  await searchPage(page);
  await expect(field(page)).toBeFocused();
  // There it stays up wherever the focus goes; the × and the magnifier follow it.
  await page.keyboard.press('Tab');
  await expect(clear(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(magnifier(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(refresh(page)).toBeFocused();
  await expectRaised(page, true);
  await page.getByRole('navigation').getByRole('link', { name: 'Notes' }).click();
  await home(page);
  await expectRaised(page, false);

  await field(page).focus();
  await page.keyboard.type('mi');
  await expect(page).toHaveURL(/#search\/text%253Dmi$/);
  await expect(field(page)).toHaveValue('mi');
  await page.keyboard.press('Escape');
  await home(page);

  await refresh(page).focus();
  await page.keyboard.press('/');
  await searchPage(page);
  await expect(field(page)).toBeFocused();
});

test('SRCH-14: Enter sends the search to its first result, and the magnifier to the page', async ({
  page,
}) => {
  await field(page).click();
  await page.keyboard.type('milk');
  await expect(cardByTitle(page, 'Pantry')).toBeVisible();
  await page.keyboard.press('Enter');
  await expectRaised(page, false);
  await expect(cardByTitle(page, 'Recipe')).toBeFocused();
  await page.keyboard.press('j');
  await expect(cardByTitle(page, 'Pantry')).toBeFocused();

  await field(page).click();
  await expectRaised(page, true);
  await magnifier(page).click();
  await expectRaised(page, false);
  await expectOnPage(page);
  await expect(page).toHaveURL(/#search\/text%253Dmilk$/);

  // With nothing found there is only the page to go to.
  await field(page).fill('zebra');
  await expect(page.getByText('No matching results.')).toBeVisible();
  await page.keyboard.press('Enter');
  await expectOnPage(page);
});

/** Fast hands are ahead of a page that is loaded on its first visit. */
test('SRCH-14: Enter pressed before the search page is there waits for its results', async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const asked = page.waitForRequest(/_shell\/search/);
  await page.route(/_shell\/search/, async (route) => {
    await held;
    await route.continue();
  });
  await field(page).focus();
  await page.keyboard.type('milk');
  await page.keyboard.press('Enter');
  await asked;
  release();
  // Marked words: these are the results, not the board they were typed over.
  await expect(cardRootByTitle(page, 'Recipe').locator('mark.search-match')).toHaveText(['milk']);
  await expect(cardByTitle(page, 'Recipe')).toBeFocused();
  await expectRaised(page, false);
});

test('SRCH-14: the × clears first and leaves with nothing to clear; Escape leaves the cursor in the field', async ({
  page,
}) => {
  await field(page).click();
  await page.getByRole('button', { name: 'Lists', exact: true }).click();
  await expect(page).toHaveURL(/#search\/list$/);
  // A tile gives the cursor back, for the words to look for among its notes.
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('milk');
  await expect(cardByTitle(page, 'Pantry')).toBeVisible();
  await expect(cardByTitle(page, 'Recipe')).toHaveCount(0);
  await clear(page).click();
  await searchPage(page);
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();

  // Without words the focus stays on the ×.
  await page.getByRole('button', { name: 'Lists', exact: true }).click();
  await clear(page).click();
  await searchPage(page);
  await expect(clear(page)).toBeFocused();
  await clear(page).click();
  await home(page);

  await field(page).click();
  await page.keyboard.type('milk');
  await page.keyboard.press('Escape');
  await home(page);
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('re');
  await expect(page).toHaveURL(/#search\/text%253Dre$/);
  await expect(cardByTitle(page, 'Recipe')).toBeVisible();
});
