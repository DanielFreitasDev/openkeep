import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  attachmentId,
  button,
  CANVAS,
  drawPath,
  drawStroke,
  inkColumn,
  px,
  savedDrawing,
} from './drawing-helpers.js';
import { enableExtras, signUpFreshUser } from './helpers.js';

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

/** Keep's toolbar, left to right: [accessible name, x, width] (y 8, height 39, measured 2026-12-19). */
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
    near(b.height, 39, 0.5);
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
  await expect(page.locator(CANVAS).locator('xpath=../..')).toHaveCSS(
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

  // Keep's glyphs sit 9px from a button's top (12px for a caret's 18px arrow);
  // the ink tools are two-tone, faded as a whole: 87% in hand, 56.6% at rest
  // (Keep's 54% would leave the body under 3:1). Only the tool in hand shows
  // its ink in the cap.
  const glyph = (name: string) => button(page, name).locator('.msym').first();
  for (const name of ['Back', 'Selection Tool', 'Undo', 'More Options']) {
    const b = await box(page, name);
    const g = await glyph(name).boundingBox();
    near((g?.y ?? 0) - b.y, 9, 0.01);
    near(g?.height ?? 0, 24, 0.01);
  }
  const caretGlyph = await button(page, 'Open Eraser Tool Options Menu')
    .locator('.msym')
    .boundingBox();
  near((caretGlyph?.y ?? 0) - 8, 12, 0.01);
  near(caretGlyph?.height ?? 0, 18, 0.01);
  await expect(glyph('Calligraphy Tool')).toHaveCSS('opacity', '0.87');
  await expect(glyph('Marker Tool')).toHaveCSS('opacity', '0.566');
  await expect(glyph('Calligraphy Tool')).toHaveCSS('--ink-cap', '#000000');
  await expect(glyph('Marker Tool')).toHaveCSS('--ink-cap', '#424242');
  // Undo and redo rest at Keep's #757575 once they can act; fullscreen is #212121.
  await expect(glyph('Fullscreen Mode')).toHaveCSS('color', 'rgb(33, 33, 33)');
  await expect(button(page, 'More Options')).toHaveCSS('color', 'rgb(117, 117, 117)');
});

test('DRAW-01: the pointer boxes a whole tool and lights its glyph; an open menu does not', async ({
  context,
  page,
}) => {
  await openDrawing(page);
  const LINE = 'rgb(229, 229, 229)';
  const main = button(page, 'Marker Tool');
  const caret = button(page, 'Open Marker Tool Color and Size Selector');
  const glyph = main.locator('.msym');
  await page.mouse.move(700, 600);
  await expect(main).toHaveCSS('box-shadow', 'none');

  // Either half lights both: a hairline round the pair, the glyph at 87% with
  // its ink in the cap, the caret dark, no wash of grey behind them.
  for (const half of [main, caret]) {
    await half.hover();
    await expect(main).toHaveCSS('box-shadow', new RegExp(LINE.replace(/[()]/g, '\\$&')));
    await expect(caret).toHaveCSS('box-shadow', new RegExp(LINE.replace(/[()]/g, '\\$&')));
    await expect(main).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(glyph).toHaveCSS('opacity', '0.87');
    await expect(glyph).toHaveCSS('--ink-cap', '#FF5252');
    await expect(caret).toHaveCSS('color', 'rgb(33, 33, 33)');
    await page.mouse.move(700, 600);
    await expect(glyph).toHaveCSS('opacity', '0.566');
  }
  // What cannot act stays dark-less, and says so with the pointer.
  await button(page, 'Undo').hover({ force: true });
  await expect(button(page, 'Undo')).toHaveCSS('cursor', 'not-allowed');
  await expect(button(page, 'Undo')).not.toHaveCSS(
    'box-shadow',
    new RegExp(LINE.replace(/[()]/g, '\\$&')),
  );

  // An open menu leaves the bar at rest once the pointer has gone.
  await button(page, 'Open grid options').first().click();
  await page.mouse.move(700, 600);
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(button(page, 'Open grid options').first()).toHaveCSS('box-shadow', 'none');
  await page.keyboard.press('Escape');

  // Keep shows no tooltip on this bar; ours are one of the extras.
  for (const [name] of KEEP_TOOLBAR) {
    await expect(button(page, name).first()).not.toHaveAttribute('data-tooltip');
  }
  await enableExtras(context);
  await page.reload();
  // The address holds the drawing open.
  await expect(page.locator(CANVAS)).toBeVisible();
  await button(page, 'Marker Tool').hover();
  await expect(page.getByTestId('tooltip')).toHaveText('Marker Tool');
});

test('DRAW-01: the ink tool in hand opens and closes its own selector; the eraser has none', async ({
  page,
}) => {
  await openDrawing(page);
  const selector = page.getByRole('dialog').filter({ has: button(page, 'Size 1') });

  // The pen starts in hand. Its button is a door that shuts, too.
  await button(page, 'Calligraphy Tool').click();
  await expect(selector).toBeVisible();
  await button(page, 'Calligraphy Tool').click();
  await expect(selector).toHaveCount(0);
  await button(page, 'Open Calligraphy Tool Color and Size Selector').click();
  await expect(selector).toBeVisible();
  await button(page, 'Calligraphy Tool').click();
  await expect(selector).toHaveCount(0);

  // Another tool is only picked, also from under an open selector.
  await button(page, 'Calligraphy Tool').click();
  await expect(selector).toBeVisible();
  await button(page, 'Marker Tool').click();
  await expect(button(page, 'Marker Tool')).toHaveAttribute('aria-pressed', 'true');
  await expect(selector).toHaveCount(0);
  await button(page, 'Marker Tool').click();
  await expect(selector).toBeVisible();

  // The eraser is picked, never opened, by its own button.
  await button(page, 'Eraser Tool').click();
  await expect(selector).toHaveCount(0);
  await button(page, 'Eraser Tool').click();
  await expect(button(page, 'Eraser Tool')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await button(page, 'Open Eraser Tool Options Menu').click();
  await expect(page.getByRole('menuitem', { name: 'Clear Page' })).toBeVisible();
  await button(page, 'Eraser Tool').click();
  await expect(page.getByRole('menu')).toHaveCount(0);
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
  const colours = ['Black', 'Red', 'Yellow', 'Green', 'Cyan', 'Purple', 'Brown'];
  for (const name of colours) await expect(button(page, name)).toBeVisible();
  await expect(button(page, 'More colors')).toBeVisible();
  // Keep names the sizes, it does not count them: the dots run from 2 to 28px.
  for (const n of [1, 2, 3, 4, 8, 12, 16, 20]) {
    await expect(button(page, `Size ${n}`)).toBeVisible();
  }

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
  // Under the pointer a colour grows to 26px and a size gets a faint ring.
  await button(page, 'Green').hover();
  await expect.poll(() => dot('Green')).toBe(26);
  const ring = button(page, 'Size 8').locator('span').first();
  await expect(ring).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
  await button(page, 'Size 8').hover();
  await expect(ring).toHaveCSS('border-top-color', /0\.12\)$/);

  // The chevron unfolds the other three rows, each colour under Keep's name,
  // and keeps its own name both ways.
  const folded = ['White', 'Crimson', 'Avocado Green', 'Deep Purple', 'Hot Pink', 'Light Teal'];
  const more = button(page, 'More colors');
  for (const name of folded) await expect(button(page, name)).toBeHidden();
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  for (const name of folded) await expect(button(page, name)).toBeVisible();
  await expect(panel.locator('button[aria-pressed]:visible')).toHaveCount(28 + 8);
  await expect.poll(async () => (await panel.boundingBox())?.height).toBe(251);
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  for (const name of folded) await expect(button(page, name)).toBeHidden();
  await expect.poll(async () => (await panel.boundingBox())?.height).toBe(101);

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
  await button(page, 'Size 12').click();
  await page.keyboard.press('Escape');
  await drawStroke(page);
  await button(page, 'Open Highlighter Tool Color and Size Selector').click();
  await expect(button(page, 'Yellow')).toHaveAttribute('aria-pressed', 'true');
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
  // Keep's widths for those dots. The pen swells from a fifth of its own, and
  // its size says how wide it came out on average.
  const [pen, highlighter] = drawing.strokes;
  expect(highlighter?.size).toBe(12);
  expect(highlighter?.widths).toBeUndefined();
  expect(pen?.widths?.[0]).toBe(5.7);
  expect(pen?.widths).toHaveLength((pen?.points.length ?? 0) / 2);
  const total = pen?.widths?.reduce((sum, width) => sum + width, 0) ?? 0;
  expect(pen?.size).toBeCloseTo(total / (pen?.widths?.length ?? 1), 1);
});

test('DRAW-01: the highlighter is a flat tip whose ink darkens only where it crosses itself', async ({
  page,
}) => {
  await openDrawing(page);
  await button(page, 'Open Highlighter Tool Color and Size Selector').click();
  await button(page, 'Size 12').click();
  await page.keyboard.press('Escape');
  // Right, down, left, and up through the first side. 28.5px wide.
  await drawPath(page, [
    [400, 400],
    [700, 400],
    [700, 560],
    [550, 560],
    [550, 300],
  ]);

  // Keep's own colours for one coat and two of its yellow, on its paper.
  const paper = [250, 250, 250];
  const coat = [251, 238, 200];
  const twice = [252, 228, 160];
  // How far the farthest channel is: one level is only how a browser rounds the blend.
  const off = async (x: number, y: number, color: number[]) => {
    const [pixel = []] = await inkColumn(page, x, y);
    return Math.max(...color.map((level, i) => Math.abs(level - (pixel[i] ?? 0))));
  };
  await expect.poll(() => off(450, 400, coat)).toBeLessThanOrEqual(1);
  expect(await off(620, 400, coat)).toBeLessThanOrEqual(1);
  expect(await off(550, 480, coat)).toBeLessThanOrEqual(1);
  expect(await off(550, 400, twice)).toBeLessThanOrEqual(1);
  // The first corner is one coat, inside of the elbow included.
  expect(await off(692, 408, coat)).toBeLessThanOrEqual(1);
  // Square ends, half the width past where the pen went down and up.
  expect(await off(388, 389, coat)).toBeLessThanOrEqual(1);
  expect(await off(388, 411, coat)).toBeLessThanOrEqual(1);
  expect(await off(383, 400, paper)).toBeLessThanOrEqual(1);
  expect(await off(561, 288, coat)).toBeLessThanOrEqual(1);
});

test('DRAW-01: the pen swells with the speed of the hand, and a tap leaves a dot', async ({
  page,
}) => {
  await openDrawing(page);
  await button(page, 'Open Calligraphy Tool Color and Size Selector').click();
  await button(page, 'Size 8').click();
  await page.keyboard.press('Escape');
  const thickness = async (x: number, y: number) =>
    (await inkColumn(page, x, y - 40, 80)).filter(([red = 255]) => red < 125).length;

  await drawPath(
    page,
    [
      [300, 300],
      [460, 300],
    ],
    { step: 2, pause: 10 },
  );
  await expect.poll(() => thickness(420, 300)).toBeGreaterThan(2);
  const slow = await thickness(420, 300);
  expect(slow).toBeLessThanOrEqual(7);

  await drawPath(
    page,
    [
      [200, 450],
      [1200, 450],
    ],
    { step: 50, pause: 0 },
  );
  await expect.poll(() => thickness(1100, 450)).toBeGreaterThan(slow * 2);
  // It opens as it goes: thin where the pen went down.
  expect(await thickness(204, 450)).toBeLessThanOrEqual(6);

  // Keep's dot is 7px here; the edge pixel of a round shape is the browser's call.
  await page.mouse.click(300, 600);
  await expect.poll(async () => Math.abs((await thickness(300, 600)) - 7)).toBeLessThanOrEqual(1);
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
  // Keep's 99.33×44 at x=103.5: 14px Google Sans with 18px and 11px at its sides.
  near(menu?.x ?? 0, 103.5, 1.5);
  near(menu?.width ?? 0, 99.33, 2);
  near(menu?.height ?? 0, 44, 0.5);
  await expect(page.getByRole('menu')).toHaveCSS('border-radius', '4px');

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

  // Delete current drawing: the one being edited goes and the other opens.
  await dialog.getByRole('button', { name: 'Edit drawing' }).first().click();
  await expect(page.getByTestId('drawing-pager')).toContainText('Drawing 1/2');
  await button(page, 'More Options').click();
  await page.getByRole('menuitem', { name: 'Delete current drawing' }).click();
  await expect(page.getByTestId('drawing-pager')).toHaveCount(0);
  await expect(page.locator(CANVAS)).toBeVisible();
  await button(page, 'Back').click();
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

  // Keep's words, announced politely, in the box every snackbar has.
  const tip = page.getByRole('status').filter({ hasText: 'Taking long notes?' });
  await expect(tip).toHaveAttribute('aria-live', 'polite');
  const words = tip.getByText(
    'Taking long notes? We’ll automatically add more space as you get to the bottom.',
    { exact: true },
  );
  await expect(words).toBeVisible();
  // Boxes in final fonts only: Google Sans can still be on its way.
  await page.evaluate('document.fonts.ready');
  // And in their place: the snackbar comes up from the foot of the window.
  const foot = async () => {
    const at = await tip.boundingBox();
    return Math.abs((at?.y ?? 0) + (at?.height ?? 0) - 870);
  };
  await expect.poll(foot).toBeLessThanOrEqual(1);
  // Measured on keep.google.com at 1440×900: the box, its two lines of
  // Roboto 14/22.4 from x=54, and an 86.6×36 "Got it" in Google Sans ending 14px in.
  const b = await tip.boundingBox();
  near(b?.x ?? 0, 30);
  near(b?.width ?? 0, 452);
  near(b?.height ?? 0, 72.78);
  near((b?.y ?? 0) + (b?.height ?? 0), 870);
  await expect(tip).toHaveCSS('background-color', 'rgb(50, 50, 50)');
  await expect(tip).toHaveCSS('border-radius', '3px');
  await expect(tip).toHaveCSS('box-shadow', /rgba\(0, 0, 0, 0\.2\) 2px 2px 2px 0px$/);
  const w = await words.boundingBox();
  near(w?.x ?? 0, 54);
  near(w?.y ?? 0, 811.22);
  near(w?.height ?? 0, 44.78);
  await expect(words).toHaveCSS('font-size', '14px');
  await expect(words).toHaveCSS('line-height', '22.4px');
  await expect(words).toHaveCSS('color', 'rgb(255, 255, 255)');
  const gotIt = tip.getByRole('button', { name: 'Got it' });
  const g = await gotIt.boundingBox();
  // 86.625 to the pixel in the Chrome Keep was measured in; this runner's
  // Chromium sets the same Google Sans about 2px narrower.
  near(g?.width ?? 0, 86.63, 3);
  near(g?.height ?? 0, 36);
  near((g?.x ?? 0) + (g?.width ?? 0), 468);
  await expect(gotIt).toHaveCSS('padding-left', '24px');
  await expect(gotIt).toHaveCSS('padding-right', '24px');
  await expect(gotIt).toHaveCSS('color', 'rgb(255, 187, 0)');
  await expect(gotIt).toHaveCSS('font-weight', '500');
  await expect(gotIt).toHaveCSS('letter-spacing', '0.25px');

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
  const strokes = async () => (await savedDrawing(context, id)).strokes.length;
  expect(await strokes()).toBe(1);

  await dialog.getByRole('button', { name: 'Edit drawing' }).click();
  await expect(page.locator(CANVAS)).toBeVisible();
  // The stroke came back: undo is not available (history is per session) but
  // the page is not blank — a second stroke makes two.
  await drawStroke(page, 0, 70);
  await button(page, 'Back').click();
  await expect(picture).toBeVisible();
  await expect.poll(strokes).toBe(2);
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
