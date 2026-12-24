import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  expectNoSidewaysScroll,
  openNoteCard,
  pageWidths,
  resizeTo,
  seedNote,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';

/**
 * Keep web in a narrow window, the default without OpenKeep extras: the
 * desktop layout squeezed rather than the phone layer (`mobile.spec.ts`).
 * Below 600px the drawer stays on its rail and the notes run one column as
 * wide as the page; below 796px of header the search field folds into an icon.
 * The places were measured on keep.google.com on 2026-12-23 (MATRIX
 * NARROW-01 to NARROW-08, PAGE-08).
 */
test.use({ viewport: { width: 480, height: 900 } });

const composer = (page: Page) => page.locator('main .group\\/composer');

/** Left edge, top, width and height, to a hundredth of a pixel. */
async function placeOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('not on the screen');
  return [box.x, box.y, box.width, box.height].map((v) => Math.round(v * 100) / 100);
}

/** Where a place ends on the right, to the pixel: the two numbers it adds are rounded already. */
const rightOf = ([x, , width]: number[]) => Math.round(x! + width!);

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await seedNote(context, { title: 'Narrow note', bodyHtml: '<p>body</p>' });
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('below 600px the composer stays, and the phone layer does not', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'New note', exact: true })).toBeHidden();
  // Keep drops the view toggle at this width.
  await expect(page.getByRole('button', { name: 'List view' })).toBeHidden();
  // One column, 88px in from the left and 8px off the right edge.
  const card = await cardByTitle(page, 'Narrow note').boundingBox();
  const composer = await page.getByLabel('Take a note…').boundingBox();
  expect(card).not.toBeNull();
  expect(composer).not.toBeNull();
  if (!card || !composer) return;
  const width = page.viewportSize()?.width ?? 0;
  expect(Math.round(card.x)).toBeLessThanOrEqual(89);
  expect(Math.round(card.x + card.width)).toBeGreaterThanOrEqual(width - 9);
});

test('the main menu opens the drawer over the page and keeps the rail', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  const railWidth = (await nav.boundingBox())?.width;
  expect(railWidth).toBe(80);
  // On the rail every row still has a name.
  await expect(nav.getByRole('link', { name: 'Reminders' })).toBeAttached();

  const cardBefore = await cardByTitle(page, 'Narrow note').boundingBox();
  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect.poll(async () => (await nav.boundingBox())?.width).toBe(280);
  // Over the page: the notes do not move.
  const cardAfter = await cardByTitle(page, 'Narrow note').boundingBox();
  expect(cardAfter?.x).toBe(cardBefore?.x);

  // Keep leaves it open while you move around, until the menu closes it.
  await nav.getByRole('link', { name: 'Reminders' }).click();
  await expect(page).toHaveURL(/#reminders/);
  expect((await nav.boundingBox())?.width).toBe(280);
  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect.poll(async () => (await nav.boundingBox())?.width).toBe(80);
});

test('the search icon leads to the search page, then opens the field there', async ({ page }) => {
  // The full field does not fit: only its icon shows.
  await expect(page.getByRole('textbox', { name: 'Search' })).toBeHidden();
  const icon = page.getByRole('button', { name: 'Search', exact: true });
  await icon.click();
  await expect(page).toHaveURL(/#search/);
  await expect(page.getByRole('textbox', { name: 'Search' })).toBeHidden();

  await icon.click();
  const field = page.getByRole('textbox', { name: 'Search' });
  await expect(field).toBeFocused();
  await page.keyboard.type('Narrow');
  await expect(page).toHaveURL(/#search\/text%253DNarrow/);
  await expect(cardByTitle(page, 'Narrow note')).toBeVisible();

  // The back arrow folds the field again and stays on the search page.
  await page.getByRole('button', { name: 'Go back', exact: true }).click();
  await expect(field).toBeHidden();
  await expect(icon).toBeVisible();
  await expect(page).toHaveURL(/#search/);
});

/**
 * A card runs from 88px to 8px off the edge of the window, and the composer is
 * centred beside the rail, 96px narrower than the window. Neither is ever
 * narrower than 344px: what has no room is cut at the edge.
 */
const PLACES = [
  { width: 320, note: 344, composerX: 80 },
  { width: 390, note: 344, composerX: 80 },
  { width: 439, note: 344, composerX: 87.5 },
  { width: 440, note: 344, composerX: 88 },
  { width: 441, note: 345, composerX: 88 },
  { width: 480, note: 384, composerX: 88 },
  { width: 599, note: 503, composerX: 88 },
];

test('NARROW-08: a card and the composer are never narrower than 344px', async ({ page }) => {
  const card = cardRootByTitle(page, 'Narrow note');
  for (const { width, note, composerX } of PLACES) {
    await resizeTo(page, width);
    await expect
      .poll(() => placeOf(composer(page)), `at ${width}px`)
      .toEqual([composerX, 72, note, 46]);
    // 24px under the composer, less the 4px the grid keeps over its first row.
    await expect
      .poll(async () => (await placeOf(card)).slice(0, 3), `at ${width}px`)
      .toEqual([88, 138, note]);
    expect((await pageWidths(page)).scrollWidth, `at ${width}px`).toBe(Math.max(440, width));
  }
});

test('NARROW-08: the page does not move sideways, except for the focus', async ({
  context,
  page,
}) => {
  for (const n of [1, 2, 3, 4]) await seedNote(context, { title: `More ${n}` });
  await page.reload();
  await page.setViewportSize({ width: 390, height: 400 });
  await expect(cardByTitle(page, 'More 4')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  const account = page.getByRole('button', { name: 'OpenKeep account' });
  const accountAt = await placeOf(account);
  // Every control of the header is on the screen: nothing wraps or hides.
  expect(rightOf(accountAt)).toBeLessThanOrEqual(390);
  await expect(page.getByRole('button', { name: 'Main menu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeVisible();

  const scrolled = () => page.evaluate<number[]>('[window.scrollX, window.scrollY]');
  await page.mouse.move(250, 200);
  await page.mouse.wheel(150, 100);
  await expect.poll(async () => (await scrolled())[1]).toBeGreaterThan(0);
  expect((await scrolled())[0]).toBe(0);
  await page.evaluate('document.activeElement.blur()');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  expect((await scrolled())[0]).toBe(0);

  // The pin is past the edge of the window; with the focus on it, it is not.
  const pin = cardRootByTitle(page, 'More 4').getByRole('button', { name: 'Pin', exact: true });
  expect((await placeOf(pin))[0]).toBeGreaterThan(390 - 20);
  await pin.focus();
  await expect.poll(async () => (await scrolled())[0]).toBeGreaterThan(0);
  expect(rightOf(await placeOf(pin))).toBeLessThanOrEqual(390);
  // The header and the rail keep their places.
  expect((await placeOf(nav))[0]).toBe(0);
  expect((await placeOf(account))[0]).toBe(accountAt[0]);
});

test('from 440px up everything has room', async ({ page }) => {
  for (const width of [440, 480, 600, 1024]) {
    await resizeTo(page, width);
    await expectNoSidewaysScroll(page);
  }
});

/** The buttons under a note that is being written, in their order. */
const TOOLBAR = [
  'Formatting options',
  'Background options',
  'Remind me',
  'Collaborator',
  'Add image',
];

test('NARROW-03, NARROW-07: 40px between the buttons, and "Close" on a second row', async ({
  page,
}) => {
  /** The first buttons and "Close", from the box they stand in. */
  const row = async (box: Locator) => {
    const [left, , width] = await placeOf(box);
    const places = [];
    for (const name of TOOLBAR) {
      places.push(await placeOf(box.getByRole('button', { name, exact: true })));
    }
    const close = await placeOf(box.getByRole('button', { name: 'Close', exact: true }));
    return {
      buttons: places.map((place) => place[0]! - left!),
      below: close[1]! - places[0]![1]!,
      fromTheEdge: left! + width! - (close[0]! + close[2]!),
    };
  };

  for (const width of [390, 480]) {
    await resizeTo(page, width);
    await page.getByLabel('Take a note…').click({ position: { x: 20, y: 20 } });
    await expect
      .poll(() => row(composer(page)), `the composer at ${width}px`)
      .toEqual({ buttons: [4, 44, 84, 124, 164], below: 34, fromTheEdge: 16 });
    await composer(page).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(composer(page).locator('.tiptap')).toHaveCount(0);
  }

  await resizeTo(page, 390);
  await openNoteCard(page, 'Narrow note');
  const dialog = await settledEditor(page);
  await expect
    .poll(() => row(dialog), 'the open note at 390px')
    .toEqual({ buttons: [4, 44, 84, 124, 164], below: 34, fromTheEdge: 16 });
  // Edge to edge below 600px; from there on 16px of page, up to 600px of note.
  for (const [width, x, noteWidth] of [
    [390, 0, 390],
    [599, 0, 599],
    [600, 16, 568],
    [632, 16, 600],
    [700, 50, 600],
  ] as const) {
    await resizeTo(page, width);
    await expect
      .poll(async () => (await placeOf(dialog)).filter((_, i) => i === 0 || i === 2), `${width}px`)
      .toEqual([x, noteWidth]);
  }
  // With room for it "Close", 2px higher than they are, stands beside the buttons again.
  await expect.poll(async () => (await row(dialog)).below).toBe(-1);
});

test('NARROW-08: what is not a note follows the window', async ({ context, page }) => {
  const list = await seedNote(context, { type: 'list', title: 'A list', items: [{ text: 'one' }] });
  await seedNote(context, { title: 'A link', bodyHtml: '<p>https://example.com</p>' });
  const gone = await seedNote(context, { title: 'Gone' });
  await context.request.post(`/api/notes/${gone}/trash`);
  await page.reload();
  await resizeTo(page, 390);

  // The cards of the search page run from the rail to the edge.
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const types = page.getByRole('region', { name: 'Types' });
  await expect.poll(async () => (await placeOf(types)).slice(0, 3)).toEqual([80, 88, 310]);

  // An empty view keeps its words beside the rail.
  const goTo = (name: string) => page.getByRole('navigation').getByRole('link', { name }).click();
  await goTo('Archive');
  const words = await placeOf(page.getByText('Your archived notes appear here'));
  expect(words[0]).toBeGreaterThanOrEqual(80);
  expect(rightOf(words)).toBeLessThanOrEqual(390);

  // The notice of the Trash wraps, and its button is cut short rather than pushed out.
  await goTo('Trash');
  await expect(cardByTitle(page, 'Gone')).toBeVisible();
  const empty = await placeOf(page.getByRole('button', { name: 'Empty Trash' }));
  expect(rightOf(empty)).toBeLessThanOrEqual(390);

  // By its address: pressing a card that is still taking its place makes Playwright
  // scroll the page sideways, and in a narrow window that leaves it under the rail.
  await page.goto(`/#LIST/${list}`);
  const dialog = await settledEditor(page);
  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Version history' }).click();
  const versions = page.getByRole('dialog', { name: 'Version history' });
  // As wide as its words, in the middle of the window.
  const [left, , wide] = await placeOf(versions);
  expect(left).toBeGreaterThanOrEqual(0);
  expect(left! + wide! / 2).toBeCloseTo(195, 0);
});

test('PAGE-08: the first card of a view has its place under what comes before it', async ({
  context,
  page,
}) => {
  const archived = await seedNote(context, { title: 'Put away' });
  await context.request.patch(`/api/notes/${archived}/state`, { data: { archived: true } });
  const trashed = await seedNote(context, { title: 'Thrown away' });
  await context.request.post(`/api/notes/${trashed}/trash`);
  const first = async (hash: string, title: string) => {
    await page.goto(`/${hash}`);
    await expect(cardByTitle(page, title)).toBeVisible();
    return expect.poll(async () => (await placeOf(cardRootByTitle(page, title)))[1], hash);
  };
  for (const [width, notes, archive, trash] of [
    [1440, 174, 80, 148],
    [480, 138, 68, 140],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await (await first('#home', 'Narrow note')).toBe(notes);
    await (await first('#archive', 'Put away')).toBe(archive);
    await (await first('#search/text%253DNarrow', 'Narrow note')).toBe(archive);
    await (await first('#trash', 'Thrown away')).toBe(trash);
  }
});

/**
 * On a touch phone the least width of the notes makes Chrome lay the page out
 * 441px wide in a window that shows 390 of them; a finger does not move it.
 */
test.describe('on a touch phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });

  test('NARROW-08: the page is laid out 441px wide, as Keep’s', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'isMobile emulation is Chromium-only');
    await expect
      .poll(async () => (await placeOf(cardRootByTitle(page, 'Narrow note')))[2])
      .toBe(344);
    await expect
      .poll(() => pageWidths(page))
      .toEqual({ innerWidth: 441, clientWidth: 390, scrollWidth: 441 });
    // The meta never caps zooming (Keep's maximum-scale=2.0 is not copied).
    const meta = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(meta).not.toMatch(/maximum-scale|user-scalable/);
  });
});
