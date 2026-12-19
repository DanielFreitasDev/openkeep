import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { attachmentId, button, CANVAS, drawStroke, px, savedDrawing } from './drawing-helpers.js';
import { signUpFreshUser } from './helpers.js';

/**
 * The drawing editor against keep.google.com, measured at 1440×900 on
 * 2026-12-19 (docs/parity evidence: keep-drawing/SPEC, 11-new-drawing.png and
 * the 12-menu-*.png shots). Boxes are compared in whole pixels, ±1.
 */

test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

async function openDrawing(page: Page) {
  await button(page, 'New note with drawing').click();
  await expect(page.locator(CANVAS)).toBeVisible();
}

const box = async (page: Page, name: string, nth = 0) => {
  const b = await button(page, name).nth(nth).boundingBox();
  if (!b) throw new Error(`${name} is not laid out`);
  return b;
};

const near = (actual: number, expected: number, tolerance = 1) =>
  expect(Math.abs(actual - expected), `${actual} vs Keep ${expected}`).toBeLessThanOrEqual(
    tolerance,
  );

/** Keep's toolbar, left to right: [accessible name, x, width] (y 8, height 38). */
const KEEP_TOOLBAR: [string, number, number][] = [
  ['Selection Tool', 68, 40],
  ['Eraser Tool', 124, 40],
  ['Open Eraser Tool Options Menu', 164, 18],
  ['Calligraphy Tool', 198, 40],
  ['Open Calligraphy Tool Color and Size Selector', 238, 18],
  ['Marker Tool', 272, 40],
  ['Open Marker Tool Color and Size Selector', 312, 18],
  ['Highlighter Tool', 346, 40],
  ['Open Highlighter Tool Color and Size Selector', 386, 18],
  ['Open grid options', 420, 40],
  ['Undo', 1220, 40],
  ['Redo', 1276, 40],
  ['Fullscreen Mode', 1332, 40],
  ['More Options', 1388, 40],
];

test('DRAW-01: the toolbar has Keep’s names, order and boxes; the page is paper-grey', async ({
  page,
}) => {
  await openDrawing(page);

  for (const [name, x, w] of KEEP_TOOLBAR) {
    const b = await box(page, name);
    near(b.x, x);
    near(b.width, w);
    near(b.y, 8);
    near(b.height, 38);
  }
  // The grid has a second button, the caret, under the same name.
  const caret = await box(page, 'Open grid options', 1);
  near(caret.x, 460);
  near(caret.width, 18);
  expect(await button(page, 'Back').boundingBox()).toMatchObject({ x: 12, width: 40 });

  // Bar: 56px with a hairline at the bottom; canvas #fafafa straight beneath.
  const header = page.locator('header').filter({ has: button(page, 'Back') });
  const bar = await header.boundingBox();
  expect(px(bar?.height)).toBe(56);
  expect(px(bar?.width)).toBe(1440);
  const canvas = await page.locator(CANVAS).boundingBox();
  expect(px(canvas?.y)).toBe(56);
  expect(px(canvas?.height)).toBe(844);
  await expect(page.locator(CANVAS).locator('xpath=..')).toHaveCSS(
    'background-color',
    'rgb(250, 250, 250)',
  );

  // The Calligraphy pen is what is in hand; Keep opens fullscreen.
  await expect(button(page, 'Calligraphy Tool')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Marker Tool')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, 'Undo')).toBeDisabled();
  await expect(button(page, 'Redo')).toBeDisabled();
  // No zoom pill without extras: Keep's page has none.
  await expect(page.getByRole('button', { name: 'Zoom in' })).toHaveCount(0);
});

test('DRAW-01: an ink tool’s selector holds 7 colours, a chevron and 8 sizes, and picks the tool', async ({
  page,
}) => {
  await openDrawing(page);
  await button(page, 'Open Marker Tool Color and Size Selector').click();

  // Opening the selector also puts the marker in hand.
  await expect(button(page, 'Marker Tool')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Calligraphy Tool')).toHaveAttribute('aria-pressed', 'false');

  const panel = button(page, 'Size 1').locator('xpath=ancestor::*[@role="dialog"][1]');
  await expect(panel).toBeVisible();
  const colours = ['Black', 'Red', 'Amber', 'Green', 'Light blue', 'Magenta', 'Brown'];
  for (const name of colours) await expect(button(page, name)).toBeVisible();
  await expect(button(page, 'More colors')).toBeVisible();
  for (let i = 1; i <= 8; i++) await expect(button(page, `Size ${i}`)).toBeVisible();

  // Marker defaults: red, second size (Keep rings the second dot).
  await expect(button(page, 'Red')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Size 2')).toHaveAttribute('aria-pressed', 'true');

  // 344×101 sheet under the bar; colours 42px apart starting at the sheet's edge.
  const sheet = await panel.boundingBox();
  near(sheet?.width ?? 0, 344);
  near(sheet?.height ?? 0, 101, 2);
  const centres: number[] = [];
  for (const name of colours) {
    const b = await button(page, name).boundingBox();
    centres.push((b?.x ?? 0) + (b?.width ?? 0) / 2);
  }
  for (const [i, c] of centres.entries()) near(c, (centres[0] ?? 0) + 42 * i);
  // The picked colour swells to 32px; the rest are 20px.
  const dot = (name: string) =>
    button(page, name)
      .locator('span')
      .evaluate((el) => el.getBoundingClientRect().width);
  expect(await dot('Red')).toBe(32);
  expect(await dot('Green')).toBe(20);

  // The chevron adds the rest of the palette.
  await button(page, 'More colors').click();
  await expect(panel.locator('button[aria-pressed]')).toHaveCount(28 + 8);
  await button(page, 'Fewer colors').click();
  await expect(panel.locator('button[aria-pressed]')).toHaveCount(7 + 8);

  // Escape closes the selector and stays in the editor.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.locator(CANVAS)).toBeVisible();
});

test('DRAW-01: colour, size and tool end up in the stroke that is saved', async ({
  context,
  page,
}) => {
  await openDrawing(page);
  await button(page, 'Open Calligraphy Tool Color and Size Selector').click();
  await button(page, 'Green').click();
  await button(page, 'Size 6').click();
  await page.keyboard.press('Escape');
  await drawStroke(page);
  await button(page, 'Open Highlighter Tool Color and Size Selector').click();
  await expect(button(page, 'Amber')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Size 4')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Brown').click();
  await page.keyboard.press('Escape');
  await drawStroke(page, 0, 60);
  await button(page, 'Back').click();

  const dialog = page.getByRole('dialog');
  const drawing = await savedDrawing(
    context,
    await attachmentId(dialog.locator('img[src*="/api/attachments/"]')),
  );
  expect(drawing.strokes.map((s) => [s.tool, s.color])).toEqual([
    ['pen', '#00C853'],
    ['highlighter', '#8D6E63'],
  ]);
  expect(drawing.strokes[0]?.size).toBe(20);
});

test('DRAW-01: the eraser has Clear Page in its menu; the selection tool has no menu', async ({
  page,
}) => {
  await openDrawing(page);
  await drawStroke(page);
  await expect(button(page, 'Undo')).toBeEnabled();

  await button(page, 'Open Eraser Tool Options Menu').click();
  await expect(button(page, 'Eraser Tool')).toHaveAttribute('aria-pressed', 'true');
  const items = page.getByRole('menuitem');
  await expect(items).toHaveText(['Clear Page']);
  const menu = await page.getByRole('menu').boundingBox();
  // Keep: 99×44 at x=104 (Roboto's "Clear Page" is a hair narrower than ours).
  near(menu?.x ?? 0, 104, 3);
  near(menu?.width ?? 0, 99, 5);
  near(menu?.height ?? 0, 44, 2);

  await items.first().click();
  // Clearing is undoable, like every other change.
  await expect(page.getByRole('menu')).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(button(page, 'Redo')).toBeEnabled();
  await button(page, 'Back').click();
  await expect(page.getByRole('dialog').locator('img[src*="/api/attachments/"]')).toBeVisible();
});

test('DRAW-01: grid options are Square, Dots, Rules, None (None picked) and save with the drawing', async ({
  context,
  page,
}) => {
  await openDrawing(page);
  await button(page, 'Open grid options').first().click();
  const radios = page.getByRole('menuitemradio');
  await expect(radios).toHaveText(['Square', 'Dots', 'Rules', 'None']);
  await expect(radios.nth(3)).toHaveAttribute('aria-checked', 'true');
  const menu = await page.getByRole('menu').boundingBox();
  near(menu?.x ?? 0, 269);
  near(menu?.width ?? 0, 360, 2);
  near(menu?.height ?? 0, 110, 2);
  const xs: number[] = [];
  for (let i = 0; i < 4; i++) xs.push((await radios.nth(i).boundingBox())?.x ?? 0);
  for (const [i, x] of [278, 366, 454, 542].entries()) near(xs[i] ?? 0, x, 2);
  expect(px((await radios.first().boundingBox())?.width)).toBe(78);
  expect(px((await radios.first().boundingBox())?.height)).toBe(98);

  await radios.nth(1).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  // The caret and the icon are the same door, and a second press shuts it.
  await button(page, 'Open grid options').nth(1).click();
  await expect(page.getByRole('menuitemradio', { name: 'Dots' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await button(page, 'Open grid options').first().click();
  await expect(page.getByRole('menu')).toHaveCount(0);

  await drawStroke(page);
  await button(page, 'Back').click();
  const dialog = page.getByRole('dialog');
  const drawing = await savedDrawing(
    context,
    await attachmentId(dialog.locator('img[src*="/api/attachments/"]')),
  );
  expect(drawing.background).toBe('dots');
});

test('DRAW-02: More Options offers New drawing, Export as image and Delete current drawing', async ({
  context,
  page,
}) => {
  await openDrawing(page);
  await drawStroke(page);
  await button(page, 'More Options').click();
  const items = page.getByRole('menuitem');
  await expect(items).toHaveText(['New drawing', 'Export as image', 'Delete current drawing']);
  const menu = await page.getByRole('menu').boundingBox();
  near(menu?.x ?? 0, 1251);
  near(menu?.width ?? 0, 177, 2);
  near(menu?.height ?? 0, 108, 2);
  for (let i = 0; i < 3; i++) expect(px((await items.nth(i).boundingBox())?.height)).toBe(32);

  // Export as image: a file named for the drawing, nothing leaves the editor.
  const download = page.waitForEvent('download');
  await items.nth(1).click();
  expect((await download).suggestedFilename()).toMatch(/^drawing\.(png|jpe?g)$/);
  await expect(page.locator(CANVAS)).toBeVisible();

  // New drawing keeps this page on the note and opens a blank one.
  await button(page, 'More Options').click();
  await page.getByRole('menuitem', { name: 'New drawing' }).click();
  await expect(button(page, 'Undo')).toBeDisabled();
  await drawStroke(page, 30, 30);
  await button(page, 'Back').click();
  const dialog = page.getByRole('dialog');
  const pictures = dialog.locator('img[src*="/api/attachments/"]');
  await expect(pictures).toHaveCount(2);
  for (const i of [0, 1]) {
    const drawing = await savedDrawing(context, await attachmentId(pictures.nth(i)));
    expect(drawing.strokes).toHaveLength(1);
  }

  // Delete current drawing: the one being edited goes, the other stays.
  await dialog.getByRole('button', { name: 'Edit drawing' }).first().click();
  await expect(page.locator(CANVAS)).toBeVisible();
  await button(page, 'More Options').click();
  await page.getByRole('menuitem', { name: 'Delete current drawing' }).click();
  await expect(page.locator(CANVAS)).toHaveCount(0);
  await expect(dialog.locator('img[src*="/api/attachments/"]')).toHaveCount(1);
});

test('DRAW-02: undo and redo walk the history; Escape closes a menu before it leaves', async ({
  page,
}) => {
  await openDrawing(page);
  await drawStroke(page);
  await expect(button(page, 'Undo')).toBeEnabled();
  await expect(button(page, 'Redo')).toBeDisabled();
  await button(page, 'Undo').click();
  await expect(button(page, 'Undo')).toBeDisabled();
  await button(page, 'Redo').click();
  await expect(button(page, 'Undo')).toBeEnabled();

  await button(page, 'More Options').click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator(CANVAS)).toBeVisible();
});

test('DRAW-02: Fullscreen Mode floats the editor as an 800×600 card and back', async ({ page }) => {
  await openDrawing(page);
  const header = page.locator('header').filter({ has: button(page, 'Back') });
  const card = header.locator('xpath=..');
  expect(await card.boundingBox()).toMatchObject({ x: 0, y: 0, width: 1440, height: 900 });

  await button(page, 'Fullscreen Mode').click();
  const floating = await card.boundingBox();
  expect(floating).toMatchObject({ x: 320, y: 150, width: 800, height: 600 });
  // The same toolbar, 56px tall, over the same paper.
  expect(px((await header.boundingBox())?.height)).toBe(56);
  await expect(page.locator(CANVAS)).toBeVisible();

  await button(page, 'Fullscreen Mode').click();
  expect(await card.boundingBox()).toMatchObject({ x: 0, y: 0, width: 1440, height: 900 });
});

test('DRAW-02: the long-notes tip is a dark snackbar, once per account, and stays until Got it', async ({
  context,
  page,
}) => {
  // This spec's beforeEach retired every tip; bring this one back.
  await context.request.patch('/api/settings', { data: { dismissedTips: [] } });
  await page.reload();
  await openDrawing(page);

  const tip = page.getByRole('status').filter({ hasText: 'Taking long notes?' });
  await expect(tip).toHaveText(
    "Taking long notes? We'll automatically add more space as you get to the bottom.Got it",
  );
  const b = await tip.boundingBox();
  near(b?.x ?? 0, 30);
  near(b?.width ?? 0, 452);
  near((b?.y ?? 0) + (b?.height ?? 0), 870);
  await expect(tip).toHaveCSS('background-color', 'rgb(50, 50, 50)');

  // It does not time out: still there after a stroke and a menu.
  await drawStroke(page);
  await expect(tip).toBeVisible();

  const saved = page.waitForResponse(
    (r) => r.url().includes('/api/settings') && r.request().method() === 'PATCH',
  );
  await tip.getByRole('button', { name: 'Got it' }).click();
  await saved;
  await expect(tip).toHaveCount(0);

  // Dismissed for the account: a new drawing after a reload does not bring it back.
  await button(page, 'Back').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goto('/');
  await openDrawing(page);
  await expect(page.getByText('Taking long notes?')).toHaveCount(0);
});

test('DRAW-02: Back saves, the note editor shows the drawing, and clicking it reopens the ink', async ({
  context,
  page,
}) => {
  await openDrawing(page);
  await drawStroke(page);
  await button(page, 'Back').click();

  const dialog = page.getByRole('dialog');
  const picture = dialog.locator('img[src*="/api/attachments/"]');
  await expect(picture).toBeVisible();
  const id = await attachmentId(picture);
  expect((await savedDrawing(context, id)).strokes).toHaveLength(1);

  await dialog.getByRole('button', { name: 'Edit drawing' }).click();
  await expect(page.locator(CANVAS)).toBeVisible();
  // The stroke came back: undo is not available (history is per session) but
  // the page is not blank — a second stroke makes two.
  await drawStroke(page, 0, 70);
  await button(page, 'Back').click();
  await expect(picture).toBeVisible();
  expect((await savedDrawing(context, id)).strokes).toHaveLength(2);
});

test('DRAW-01: on a phone the toolbar scrolls instead of pushing undo and ⋮ off screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openDrawing(page);
  const more = await button(page, 'More Options').boundingBox();
  expect((more?.x ?? 0) + (more?.width ?? 0)).toBeLessThanOrEqual(360);
  expect((await button(page, 'Back').boundingBox())?.x).toBeGreaterThanOrEqual(0);
  // The paper picker is out of sight but reachable by scrolling the tool row.
  await button(page, 'Open grid options').first().scrollIntoViewIfNeeded();
  await button(page, 'Open grid options').first().click();
  await expect(page.getByRole('menuitemradio')).toHaveCount(4);
  // The menu stays on screen too.
  const menu = await page.getByRole('menu').boundingBox();
  expect(menu?.x).toBeGreaterThanOrEqual(0);
  expect((menu?.x ?? 0) + (menu?.width ?? 0)).toBeLessThanOrEqual(360);
});

test('DRAW-01: the toolbar works from the keyboard', async ({ page }) => {
  await openDrawing(page);
  const caret = button(page, 'Open Calligraphy Tool Color and Size Selector');
  await caret.focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Size 1')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Size 1')).toHaveCount(0);
  await expect(page.locator(CANVAS)).toBeVisible();

  // A menu opened from the keyboard hands its first item the focus and
  // gives the button its focus back when Escape closes it.
  const more = button(page, 'More Options');
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'New drawing' })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(more).toBeFocused();
});
