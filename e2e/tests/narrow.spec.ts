import { randomUUID } from 'node:crypto';
import type { BrowserContext } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  expectNoSidewaysScroll,
  pageWidths,
  resizeTo,
  signUpFreshUser,
} from './helpers.js';

/**
 * Keep web in a narrow window, the default without OpenKeep extras: the
 * desktop layout squeezed rather than the phone layer (`mobile.spec.ts`).
 * Below 600px the drawer stays on its rail and the notes run one column as
 * wide as the page; below 796px of header the search field folds into an icon.
 */
test.use({ viewport: { width: 480, height: 900 } });

async function seedNote(context: BrowserContext, title: string) {
  const res = await context.request.post('/api/notes', {
    data: {
      id: randomUUID(),
      type: 'text',
      title,
      bodyHtml: '<p>body</p>',
      items: [],
      pinned: false,
      color: 'default',
      background: 'none',
    },
  });
  expect(res.ok(), `seed failed: ${res.status()}`).toBeTruthy();
}

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await seedNote(context, 'Narrow note');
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
 * Keep fixes a 440px page below 440px of content and scrolls sideways
 * (NARROW-08, measured 2026-12-19 in Chrome with 12px classic scrollbars):
 * overflow 62px at a 390 viewport, 13 at 439, 12 at 440, 11 at 441; at that
 * minimum the card is 344px and the composer 342px. Headless Chromium hides
 * its scrollbars, so a Keep viewport of V is a viewport of V - 12 here.
 */
const KEEP_SCROLLBAR = 12;
const KEEP_OVERFLOW = [
  { keepViewport: 390, overflow: 62 },
  { keepViewport: 439, overflow: 13 },
  { keepViewport: 440, overflow: 12 },
  { keepViewport: 441, overflow: 11 },
];

for (const { keepViewport, overflow } of KEEP_OVERFLOW) {
  test(`below 440px of content the page scrolls sideways like Keep's at ${keepViewport}`, async ({
    page,
  }) => {
    await resizeTo(page, keepViewport - KEEP_SCROLLBAR);
    // The grid re-measures its column on a resize observer: let it settle.
    await expect
      .poll(async () => {
        const widths = await pageWidths(page);
        return widths.scrollWidth - widths.clientWidth;
      })
      .toBe(overflow);
    expect((await pageWidths(page)).scrollWidth).toBe(440);
  });
}

for (const width of [320, 390, 439, 440, 441, 480]) {
  test(`the page is as wide as the window, never under 440px, at ${width}px`, async ({ page }) => {
    await resizeTo(page, width);
    await expect.poll(async () => (await pageWidths(page)).scrollWidth).toBe(Math.max(440, width));
    // Laid out as at 440: one column from 88px to 8px off the page's edge,
    // the composer two pixels narrower than the card (Keep: 344 / 342).
    const page440 = Math.max(440, width);
    await expect
      .poll(async () =>
        Math.round((await cardByTitle(page, 'Narrow note').boundingBox())?.width ?? 0),
      )
      .toBe(page440 - 96);
    const card = await cardByTitle(page, 'Narrow note').boundingBox();
    const composer = await page.getByLabel('Take a note…').boundingBox();
    expect(Math.round(card?.x ?? 0)).toBe(88);
    expect(Math.round(composer?.width ?? 0)).toBe(page440 - 98);
    if (width <= 440) {
      expect(Math.round(card?.width ?? 0)).toBe(344);
      expect(Math.round(composer?.width ?? 0)).toBe(342);
    }
  });
}

test('at 390px the header and the rail keep their place when the page scrolls sideways', async ({
  page,
}) => {
  await resizeTo(page, 390);
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  const account = page.getByRole('button', { name: 'OpenKeep account' });
  const accountBox = await account.boundingBox();
  // Every header control is on screen at the window's width: nothing wraps or hides.
  expect(accountBox).not.toBeNull();
  expect((accountBox?.x ?? 0) + (accountBox?.width ?? 0)).toBeLessThanOrEqual(390);
  await expect(page.getByRole('button', { name: 'Main menu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
  expect((await nav.boundingBox())?.width).toBe(80);

  await page.evaluate('window.scrollTo(50, 0)');
  await expect.poll(async () => page.evaluate('window.scrollX')).toBe(50);
  expect((await nav.boundingBox())?.x).toBe(0);
  expect((await account.boundingBox())?.x).toBe(accountBox?.x);
  // The notes did move: the card slid 50px to the left.
  expect(Math.round((await cardByTitle(page, 'Narrow note').boundingBox())?.x ?? 0)).toBe(88 - 50);
});

test('Keep web needs no sideways scroll from 440px up', async ({ page }) => {
  for (const width of [440, 480, 600, 1024]) {
    await resizeTo(page, width);
    await expectNoSidewaysScroll(page);
  }
});

/**
 * On a touch phone Keep serves the same 440px page; Chrome grows the layout
 * viewport to 441 and keeps the 390px visual one (measured: innerWidth 441,
 * clientWidth 390). OpenKeep's viewport meta lands on the same numbers.
 */
test.describe('on a touch phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });

  test('the layout viewport grows to 441px like Keep, with the page 441px wide', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'isMobile emulation is Chromium-only');
    const widths = await pageWidths(page);
    expect(widths.innerWidth).toBe(441);
    expect(widths.clientWidth).toBe(390);
    expect(widths.scrollWidth).toBe(441);
    // The meta never caps zooming (Keep's maximum-scale=2.0 is not copied).
    const meta = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(meta).not.toMatch(/maximum-scale|user-scalable/);
  });
});
