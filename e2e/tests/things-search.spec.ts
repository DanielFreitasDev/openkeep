import { expect, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, composeNote, signUpFreshUser } from './helpers.js';

/** One note per Things category, in Keep's order: Books … TV. */
const NOTES = [
  { title: 'Books to read', body: 'Dune and other novels' },
  { title: 'Pizza night', body: 'recipe: flour, cheese and tomato' },
  { title: 'Movie night', body: 'the new film at the cinema' },
  { title: 'Concert playlist', body: 'guitar songs for the band' },
  { title: 'Museum visit', body: 'the museum and the beach' },
  { title: 'Trip plan', body: 'flight and hotel booked' },
  { title: 'Series episode', body: 'new episode of the sitcom' },
];
const TILES = ['Books', 'Food', 'Movies', 'Music', 'Places', 'Travel', 'TV'];

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

async function seed(page: import('@playwright/test').Page, notes = NOTES) {
  for (const note of notes) await composeNote(page, note);
}

/** The tiles a card shows, by caption, leaving out its More/Less control. */
async function tiles(card: import('@playwright/test').Locator) {
  const names = await card.getByRole('button').allInnerTexts();
  return names.filter((n) => n !== 'More' && n !== 'Less');
}

test('Things: tiles for the categories the notes are about, in Keep’s order, with More and Less', async ({
  page,
}) => {
  await seed(page);

  await page.getByRole('textbox', { name: 'Search' }).click();
  await expect(page).toHaveURL(/\/#search$/);
  const things = page.getByRole('region', { name: 'Things' });
  await expect(things).toBeVisible();

  // One row of four, and the control for the rest.
  await expect.poll(() => tiles(things)).toEqual(TILES.slice(0, 4));
  const more = things.getByRole('button', { name: 'More' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect.poll(() => tiles(things)).toEqual(TILES);
  const less = things.getByRole('button', { name: 'Less' });
  await expect(less).toHaveAttribute('aria-expanded', 'true');
  await less.click();
  await expect.poll(() => tiles(things)).toEqual(TILES.slice(0, 4));

  // The other cards have no more than a row of what they offer: no control.
  await expect(page.getByRole('region', { name: 'Types' })).toHaveCount(0);
});

test('Things: More and Less work from the keyboard and keep four to a row at a narrow width', async ({
  page,
}) => {
  await seed(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/search');
  const things = page.getByRole('region', { name: 'Things' });
  await expect(things).toBeVisible();
  await expect.poll(() => tiles(things)).toEqual(TILES.slice(0, 4));

  // Four squares side by side, and the card's edge is the window's.
  const boxes = await things
    .getByRole('button', { name: /^(Books|Food|Movies|Music)$/ })
    .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(boxes).size).toBe(1);

  const more = things.getByRole('button', { name: 'More' });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => tiles(things)).toEqual(TILES);
  // Focus stays on the control, which now says Less.
  await expect(things.getByRole('button', { name: 'Less' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect.poll(() => tiles(things)).toEqual(TILES.slice(0, 4));
  await expect(things.getByRole('button', { name: 'More' })).toBeFocused();

  // The wide layout agrees.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => tiles(things)).toEqual(TILES.slice(0, 4));
  await things.getByRole('button', { name: 'More' }).click();
  await expect.poll(() => tiles(things)).toEqual(TILES);
});

test('Things: a card with a row or less of tiles has no More', async ({ page }) => {
  await seed(page, NOTES.slice(0, 4));
  await page.getByRole('textbox', { name: 'Search' }).click();
  const things = page.getByRole('region', { name: 'Things' });
  await expect.poll(() => tiles(things)).toEqual(TILES.slice(0, 4));
  await expect(things.getByRole('button', { name: 'More' })).toHaveCount(0);
});

test('Things: a tile filters the board, and combines with text and the other filters', async ({
  page,
}) => {
  await seed(page);
  await page.getByRole('textbox', { name: 'Search' }).click();
  await page
    .getByRole('region', { name: 'Things' })
    .getByRole('button', { name: 'Movies' })
    .click();

  await expect(page).toHaveURL(/#search\/categories%253DMOVIES$/);
  await expect(cardByTitle(page, 'Movie night')).toBeVisible();
  await expect(cardByTitle(page, 'Pizza night')).toHaveCount(0);
  await expect(cardByTitle(page, 'Trip plan')).toHaveCount(0);
  // The tiles give way to the results, with the category as a chip.
  await expect(page.getByRole('region', { name: 'Things' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '× Movies' })).toBeVisible();

  // Text narrows it further, accent-insensitively and by prefix.
  await page.getByRole('textbox', { name: 'Search' }).fill('cinem');
  await expect(cardByTitle(page, 'Movie night')).toBeVisible();
  await page.getByRole('textbox', { name: 'Search' }).fill('flour');
  await expect(page.getByText('No matching results.')).toBeVisible();

  // Dropping the text keeps the category; dropping the chip returns to the cards.
  await page.getByRole('textbox', { name: 'Search' }).fill('night');
  await expect(cardByTitle(page, 'Movie night')).toBeVisible();
  await expect(cardByTitle(page, 'Pizza night')).toHaveCount(0);
  await page.getByRole('button', { name: '× Movies' }).click();
  await expect(cardByTitle(page, 'Movie night')).toBeVisible();
  await expect(cardByTitle(page, 'Pizza night')).toBeVisible();
  await expect(page).not.toHaveURL(/categories/);
});

test('Things: the tiles follow the notes as they are deleted', async ({ page }) => {
  await seed(page, NOTES.slice(3, 7));
  await page.getByRole('textbox', { name: 'Search' }).click();
  const things = page.getByRole('region', { name: 'Things' });
  await expect.poll(() => tiles(things)).toEqual(['Music', 'Places', 'Travel', 'TV']);

  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  await cardRootByTitle(page, 'Trip plan').hover();
  await cardRootByTitle(page, 'Trip plan')
    .getByRole('button', { name: 'More', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Delete note' }).click();

  await page.getByRole('textbox', { name: 'Search' }).click();
  await expect
    .poll(() => tiles(page.getByRole('region', { name: 'Things' })))
    .toEqual(['Music', 'Places', 'TV']);
});
