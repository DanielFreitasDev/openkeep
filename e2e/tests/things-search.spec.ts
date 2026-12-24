import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';
import { serverNote } from './local-data.js';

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

const searchBox = (page: import('@playwright/test').Page) =>
  page.getByRole('textbox', { name: 'Search' });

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
  // The tiles give way to the results, and the box says what it searches in.
  await expect(page.getByRole('region', { name: 'Things' })).toHaveCount(0);
  await expect(searchBox(page)).toHaveAttribute('placeholder', 'Search within "Movies"');

  // Text narrows it further, accent-insensitively and by prefix.
  await page.getByRole('textbox', { name: 'Search' }).fill('cinem');
  await expect(cardByTitle(page, 'Movie night')).toBeVisible();
  await page.getByRole('textbox', { name: 'Search' }).fill('flour');
  await expect(page.getByText('No matching results.')).toBeVisible();

  // Dropping the text keeps the category; the × of the box drops both.
  await page.getByRole('textbox', { name: 'Search' }).fill('night');
  await expect(cardByTitle(page, 'Movie night')).toBeVisible();
  await expect(cardByTitle(page, 'Pizza night')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page).toHaveURL(/\/#search$/);
  await expect(searchBox(page)).toHaveValue('');
  await expect(searchBox(page)).toHaveAttribute('placeholder', 'Search');
  await expect(page.getByRole('region', { name: 'Things' })).toBeVisible();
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

test('Things: a note that does not belong is taken out of the results, for good', async ({
  context,
  page,
}) => {
  await seed(page, [
    { title: 'Pizza night', body: 'recipe: flour, cheese and tomato' },
    { title: 'Tomato soup', body: 'recipe: tomato and bread' },
    { title: 'Birthday cake', body: 'recipe: flour, eggs and butter' },
    ...NOTES.slice(4, 6),
  ]);
  const remove = page.getByRole('menuitem', { name: 'Remove from results' });
  const menuOf = async (title: string) => {
    await cardRootByTitle(page, title).hover();
    await cardRootByTitle(page, title).getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Make a copy' })).toBeVisible();
  };
  // Nowhere but in the results of a category.
  await menuOf('Pizza night');
  await expect(remove).toHaveCount(0);
  await page.keyboard.press('Escape');

  await searchBox(page).click();
  await page.getByRole('region', { name: 'Things' }).getByRole('button', { name: 'Food' }).click();
  await expect(cardByTitle(page, 'Tomato soup')).toBeVisible();

  // From a card: it goes, and nothing is said.
  await menuOf('Pizza night');
  await remove.click();
  await expect(cardByTitle(page, 'Pizza night')).toHaveCount(0);
  await expect(page.locator('[data-snackbars] output')).toHaveCount(0);

  // From the selection bar.
  await cardRootByTitle(page, 'Tomato soup').hover();
  await cardRootByTitle(page, 'Tomato soup')
    .getByRole('button', { name: /^Select/ })
    .click();
  await page.getByTestId('selection-bar').getByRole('button', { name: 'More' }).click();
  await remove.click();
  await expect(cardByTitle(page, 'Tomato soup')).toHaveCount(0);
  await expect(page.getByTestId('selection-bar')).toHaveCount(0);

  // From the open note, which stays open.
  await openNoteCard(page, 'Birthday cake');
  const editor = page.getByRole('dialog');
  await editor.getByRole('button', { name: 'More', exact: true }).click();
  await remove.click();
  await expect(editor).toBeVisible();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByText('No matching results.')).toBeVisible();

  // The notes are untouched, and stay out of the category.
  await expect
    .poll(async () => (await serverNote(context, 'Birthday cake'))?.hiddenThings)
    .toEqual(['FOOD']);
  await page.goto('/#home');
  await page.reload();
  await expect(cardByTitle(page, 'Pizza night')).toBeVisible();
  await searchBox(page).click();
  await expect
    .poll(() => tiles(page.getByRole('region', { name: 'Things' })))
    .toEqual(['Places', 'Travel']);
});

test('search tiles: Keep’s blue Things icons, and More as Keep’s text button', async ({ page }) => {
  await seed(page);
  await page.getByRole('textbox', { name: 'Search' }).click();
  const things = page.getByRole('region', { name: 'Things' });
  await expect.poll(() => tiles(things)).toEqual(TILES.slice(0, 4));

  // The icon is painted in Google blue on the grey tile (keep.google.com).
  const iconColors = await things
    .getByRole('button', { name: /^(Books|Food|Movies|Music)$/ })
    .evaluateAll((els) =>
      els.map((el) => {
        const icon = el.querySelector('[aria-hidden="true"]');
        const win = globalThis as unknown as {
          getComputedStyle(n: unknown): { backgroundColor: string };
        };
        return icon ? win.getComputedStyle(icon).backgroundColor : null;
      }),
    );
  expect(iconColors).toEqual(Array(4).fill('rgb(66, 133, 244)'));

  // "More": 36px tall, 2px under the card's top and 4px in from its side
  // (read once the cards have finished sliding in).
  const more = things.getByRole('button', { name: 'More' });
  const offsets = await things.evaluate(async (card) => {
    type Box = { top: number; right: number; height: number };
    type El = {
      getAnimations(o: { subtree: boolean }): { finished: Promise<unknown> }[];
      getBoundingClientRect(): Box;
      querySelector(s: string): El | null;
    };
    const el = card as unknown as El;
    await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished));
    const c = el.getBoundingClientRect();
    const b = el.querySelector('button[aria-expanded]')?.getBoundingClientRect();
    return b ? [b.height, b.top - c.top, c.right - b.right] : null;
  });
  expect(offsets).toEqual([36, 2, 4]);
  await expect(more).toHaveCSS('font-size', '14px');
  await more.hover();
  await expect(more).toHaveCSS('background-color', 'rgba(95, 99, 104, 0.04)');
  await more.click();
  await page.mouse.move(5, 5);
  // Still holding the focus, as Less: Keep's 12% wash.
  await expect(things.getByRole('button', { name: 'Less' })).toHaveCSS(
    'background-color',
    'rgba(95, 99, 104, 0.12)',
  );
});

test('search tiles write Keep’s addresses, and those addresses open the same filters', async ({
  context,
  page,
}) => {
  const work = await (await context.request.post('/api/labels', { data: { name: 'Work' } })).json();
  const plain = await (
    await context.request.post('/api/notes', {
      data: { title: 'Plain note', bodyHtml: '<p>a b</p>' },
    })
  ).json();
  const mint = await (
    await context.request.post('/api/notes', {
      data: { title: 'Mint note', bodyHtml: '<p>a b</p>', color: 'mint' },
    })
  ).json();
  expect((await context.request.put(`/api/notes/${plain.id}/labels/${work.id}`)).ok()).toBe(true);
  expect(mint.color).toBe('mint');
  await page.reload();
  await page.goto('/#search');

  // The label tile: `tags=<name>`, and typed text goes first (Keep).
  await page.getByRole('region', { name: 'Labels' }).getByRole('button', { name: 'Work' }).click();
  await expect(page).toHaveURL(/\/#search\/tags%253DWork$/);
  await expect(cardByTitle(page, 'Plain note')).toBeVisible();
  await page.getByRole('textbox', { name: 'Search' }).fill('a b');
  await expect(page).toHaveURL(/\/#search\/text%253Da%252Cb%2526tags%253DWork$/);

  // The colour tile: Keep's word for the colour, Mint is "green".
  await page.goto('/#search');
  await page.getByRole('region', { name: 'Colors' }).getByRole('button', { name: 'Mint' }).click();
  await expect(page).toHaveURL(/\/#search\/color%253Dgreen$/);
  await expect(cardByTitle(page, 'Mint note')).toBeVisible();
  await expect(cardByTitle(page, 'Plain note')).toHaveCount(0);

  // And the other way: Keep's addresses, typed or followed, open the filters.
  await page.goto('/#search/text%253Da%252Cb%2526color%253Dgreen');
  await expect(searchBox(page)).toHaveAttribute('placeholder', 'Search within "Mint"');
  await expect(page.getByRole('textbox', { name: 'Search' })).toHaveValue('a b');
  await expect(cardByTitle(page, 'Mint note')).toBeVisible();
  await expect(cardByTitle(page, 'Plain note')).toHaveCount(0);
  // A fresh load of an address as Keep writes it.
  await page.goto('/#search/tags%253DWork');
  await page.reload();
  await expect(searchBox(page)).toHaveAttribute('placeholder', 'Search within "Work"');
  await expect(cardByTitle(page, 'Plain note')).toBeVisible();
  await expect(cardByTitle(page, 'Mint note')).toHaveCount(0);
});
