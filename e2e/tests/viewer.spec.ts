import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { addPicture, button, CANVAS, drawStroke, px } from './drawing-helpers.js';
import { signUpFreshUser } from './helpers.js';
import { solidPng } from './png.js';

/**
 * The photo viewer and the editor's "Remove image" against keep.google.com,
 * measured at 1440×900 on 2026-12-19 (keep-drawing/41-click-image-0.png,
 * 05-viewer2.json, SPEC §Image viewer).
 */

test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  // Browser code as a string: the e2e package compiles against Node's libs.
  await page.addInitScript(`
    window.__printCalls = 0;
    window.print = () => { window.__printCalls++; };
  `);
});

const BLUE = solidPng(600, 400, [70, 130, 180]);
const RED = solidPng(300, 200, [200, 60, 60]);

/** A note with two pictures, open in the editor. */
async function openNoteWithPictures(
  context: BrowserContext,
  page: Page,
  title = '',
  bodyHtml = '<p>pictures</p>',
): Promise<Locator> {
  const res = await context.request.post('/api/notes', {
    data: { type: 'text', title, bodyHtml },
  });
  const note = (await res.json()) as { id: string };
  await page.goto(`/?note=${note.id}`);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await addPicture(page, dialog, BLUE, 'blue.png');
  await addPicture(page, dialog, RED, 'red.png');
  return dialog;
}

const viewer = (page: Page) => page.getByRole('dialog', { name: 'Showing viewer.' });
const shown = (page: Page) => viewer(page).locator('img[src*="/api/attachments/"]');
const box = async (locator: Locator) => {
  const b = await locator.boundingBox();
  if (!b) throw new Error('not laid out');
  return { x: px(b.x), y: px(b.y), width: px(b.width), height: px(b.height) };
};
const near = (actual: number, expected: number, tolerance = 1) =>
  expect(Math.abs(actual - expected), `${actual} vs Keep ${expected}`).toBeLessThanOrEqual(
    tolerance,
  );

test('VIEW: a click on a picture shows the viewer — announced, dark, with Keep’s bar, arrow and zoom pill', async ({
  context,
  page,
}) => {
  const dialog = await openNoteWithPictures(context, page);
  await dialog.getByRole('button', { name: 'Open image' }).first().click();

  // "Showing viewer." is the dialog's name; the page behind shows through
  // Keep's veil, #1e1f20 at 92% — and the note it came from is still painted
  // under it, its scrim lightened to black at 19% as Keep does, but inert.
  await expect(viewer(page)).toBeVisible();
  await expect(viewer(page)).toHaveCSS('background-color', 'rgba(30, 31, 32, 0.92)');
  const note = page.locator('[role="dialog"][inert][aria-hidden="true"]');
  await expect(note).toHaveCount(1);
  expect(await box(note)).toMatchObject({ x: 420, width: 600 });
  await expect(page.locator('.editor-scrim')).toHaveCSS('background-color', /0\.192\)$/);

  // The picture sits at its natural 600×400, centred on the window.
  const pic = await box(shown(page));
  near(pic.x, 420);
  near(pic.y, 250);
  expect(pic.width).toBe(600);
  expect(pic.height).toBe(400);

  // Bar: × at the left, the image glyph and the title ("Photo note" when
  // the note has none), Print and the pen at the right.
  // Measured on keep.google.com at 1440×900: 40px buttons, × at (16,12), the
  // glyph at (67,23), the title at x=96, the pen ending 16px from the edge.
  const close = await box(viewer(page).getByRole('button', { name: 'Close' }));
  expect(close).toMatchObject({ x: 16, y: 12, width: 40, height: 40 });
  const glyph = await box(viewer(page).getByRole('img', { name: 'Image icon' }).locator('..'));
  expect(glyph).toMatchObject({ x: 67, y: 23, width: 18, height: 18 });
  const title = viewer(page).getByText('Photo note');
  near((await box(title)).x, 96);
  await expect(title).toHaveCSS('color', 'rgb(196, 199, 197)');
  await expect(title).toHaveCSS('font-weight', '500');
  const print = await box(button(page, 'Print'));
  const pen = await box(button(page, 'Edit drawing'));
  expect(print).toMatchObject({ x: 1336, y: 12, width: 40, height: 40 });
  expect(pen).toMatchObject({ x: 1384, y: 12, width: 40, height: 40 });

  // One round arrow, at the right edge, because this is the first picture.
  const next = await box(button(page, 'Next image'));
  expect(next).toMatchObject({ width: 40, height: 40 });
  near(next.x, 1380);
  near(next.y, 430);
  await expect(button(page, 'Previous image')).toHaveCount(0);

  // The zoom pill: − · reset · +, 124×44, 16px off the bottom edge, centred.
  const pill = await box(button(page, 'Zoom out').locator('xpath=..'));
  expect(pill).toMatchObject({ x: 658, y: 840, width: 124, height: 44 });
  const [out, reset, zoomIn] = await Promise.all(
    ['Zoom out', 'Reset zoom', 'Zoom in'].map((n) => box(button(page, n))),
  );
  expect([out?.x, reset?.x, zoomIn?.x]).toEqual([660, 700, 740]);
});

test('VIEW-01: the note stays under the veil, out of reach, and takes the focus back on close', async ({
  context,
  page,
}) => {
  // An empty body: the case that used to leave a bogus step for Undo.
  const dialog = await openNoteWithPictures(context, page, 'Pictures only', '');
  const opener = dialog.getByRole('button', { name: 'Open image' }).first();
  await opener.click();
  await expect(viewer(page)).toBeFocused();

  // Tab goes round the viewer's own controls, never into the note beneath.
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate<boolean>("document.activeElement?.closest('[inert]') === null"),
    ).toBe(true);
    await expect(viewer(page).locator(':focus')).toHaveCount(1);
  }
  // A press on the veil closes the viewer and nothing else.
  await viewer(page).click({ position: { x: 200, y: 450 } });
  await expect(viewer(page)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(/#NOTE\//);
  await expect(opener).toBeFocused();

  // Escape too; and the trip leaves nothing for Undo to take back (an empty
  // body used to put a step in the body's history on every open).
  await opener.click();
  await page.keyboard.press('Escape');
  await expect(viewer(page)).toHaveCount(0);
  await expect(opener).toBeFocused();
  const history = page.getByRole('dialog');
  await expect(history.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await expect(history.getByRole('button', { name: 'Redo', exact: true })).toBeDisabled();
});

test('VIEW: the arrows and the arrow keys walk the pictures and stop at the ends', async ({
  context,
  page,
}) => {
  const dialog = await openNoteWithPictures(context, page);
  await dialog.getByRole('button', { name: 'Open image' }).first().click();
  await expect(shown(page)).toHaveAttribute('alt', 'Image 1 of 2');

  await button(page, 'Next image').click();
  await expect(shown(page)).toHaveAttribute('alt', 'Image 2 of 2');
  // The second picture is 300×200, centred; now only "previous" is offered.
  expect(await box(shown(page))).toMatchObject({ x: 570, y: 350, width: 300, height: 200 });
  await expect(button(page, 'Next image')).toHaveCount(0);
  const prev = await box(button(page, 'Previous image'));
  near(prev.x, 20);
  expect(prev.width).toBe(40);

  await page.keyboard.press('ArrowRight'); // nothing after the last one
  await expect(shown(page)).toHaveAttribute('alt', 'Image 2 of 2');
  await page.keyboard.press('ArrowLeft');
  await expect(shown(page)).toHaveAttribute('alt', 'Image 1 of 2');
  await page.keyboard.press('ArrowLeft'); // nothing before the first
  await expect(shown(page)).toHaveAttribute('alt', 'Image 1 of 2');
  await page.keyboard.press('ArrowRight');
  await expect(shown(page)).toHaveAttribute('alt', 'Image 2 of 2');
});

test('VIEW: − / reset / + and the + and − keys zoom; a new picture starts unzoomed', async ({
  context,
  page,
}) => {
  const dialog = await openNoteWithPictures(context, page);
  await dialog.getByRole('button', { name: 'Open image' }).first().click();
  const picture = shown(page);

  await expect(button(page, 'Zoom out')).toBeDisabled();
  await expect(button(page, 'Reset zoom')).toBeDisabled();
  await button(page, 'Zoom in').click();
  await expect(picture).toHaveAttribute('style', /scale\(1\.25\)/);
  await expect(button(page, 'Reset zoom')).toBeEnabled();
  await page.keyboard.press('+');
  await expect(picture).toHaveAttribute('style', /scale\(1\.5625\)/);
  await page.keyboard.press('-');
  await expect(picture).toHaveAttribute('style', /scale\(1\.25\)/);
  await button(page, 'Reset zoom').click();
  await expect(picture).toHaveAttribute('style', /scale\(1\)/);

  await button(page, 'Zoom in').click();
  await button(page, 'Next image').click();
  await expect(picture).toHaveAttribute('style', /scale\(1\)/);
});

test('VIEW: Escape and × close back to the note; the title shows when the note has one', async ({
  context,
  page,
}) => {
  const dialog = await openNoteWithPictures(context, page, 'Holiday');
  await dialog.getByRole('button', { name: 'Open image' }).first().click();
  await expect(viewer(page).getByText('Holiday')).toBeVisible();
  await expect(viewer(page).getByText('Photo note')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(viewer(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/viewer=/);
  await expect(dialog.getByRole('button', { name: 'Add image' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Open image' }).last().click();
  await viewer(page).getByRole('button', { name: 'Close' }).click();
  await expect(viewer(page)).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Add image' })).toBeVisible();
});

test('VIEW: Print sends the photograph to the printer', async ({ context, page }) => {
  const dialog = await openNoteWithPictures(context, page);
  await dialog.getByRole('button', { name: 'Open image' }).first().click();
  await button(page, 'Print').click();
  expect(await page.evaluate<number>('window.__printCalls')).toBe(1);
  await expect(page.locator('#print-root img.print-photo')).toHaveCount(1);
});

test('DRAW-03: the viewer’s pen draws on a photo; the render replaces it and reopens on the photo', async ({
  context,
  page,
}) => {
  const dialog = await openNoteWithPictures(context, page);
  await dialog.getByRole('button', { name: 'Open image' }).first().click();
  await button(page, 'Edit drawing').click();

  // The drawing editor covers everything, with the photo as the paper. As on
  // Keep the ruling is offered there too, and there is no long-notes tip: a
  // photo's page never grows.
  await expect(page.locator(CANVAS)).toBeVisible();
  await expect(viewer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/photo=/);
  await expect(button(page, 'Open grid options').first()).toBeVisible();
  await expect(page.getByText('Taking long notes?')).toHaveCount(0);
  await drawStroke(page);
  await button(page, 'Back').click();

  // Back lands on the note, not the viewer (Keep): still two pictures, the
  // annotated render first, in the photo's own place.
  const pictures = dialog.locator('img[src*="/api/attachments/"]');
  const editButtons = dialog.getByRole('button', { name: 'Edit drawing' });
  await expect(viewer(page)).toHaveCount(0);
  await expect(editButtons).toHaveCount(1);
  await expect(pictures).toHaveCount(2);
  await expect(pictures.first()).toHaveAttribute('alt', 'Drawing 1 of 2');

  // Reopened, the ink and the photo come back together.
  await editButtons.click();
  await expect(page.locator(CANVAS)).toBeVisible();
  await drawStroke(page, 0, 70);
  await button(page, 'Back').click();
  await expect(editButtons).toHaveCount(1);

  // Keep replaced the photo: removing the drawing leaves the other picture only.
  await pictures.first().hover();
  await dialog.getByRole('button', { name: 'Remove image' }).first().click();
  await expect(pictures).toHaveCount(1);
  await expect(editButtons).toHaveCount(0);
  await expect(pictures.first()).toHaveAttribute('alt', 'Image');
});

test('DRAW-03: the viewer’s pen reads “Edit drawing” on a drawing too', async ({
  context,
  page,
}) => {
  const res = await context.request.post('/api/notes', {
    data: { type: 'text', title: 'Sketch', bodyHtml: '<p>s</p>' },
  });
  const note = (await res.json()) as { id: string };
  await page.goto(`/?note=${note.id}`);
  await page.getByRole('dialog').getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Add drawing' }).click();
  await drawStroke(page);
  await button(page, 'Back').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Edit drawing' })).toBeVisible();

  // Opened in the viewer by its URL, the pen still reads "Edit drawing".
  const id = /\/api\/attachments\/([0-9a-f-]{36})/.exec(
    (await dialog.locator('img[src*="/api/attachments/"]').getAttribute('src')) ?? '',
  )?.[1];
  await page.goto(`/?note=${note.id}&viewer=${id}`);
  await button(page, 'Edit drawing').click();
  await expect(page.locator(CANVAS)).toBeVisible();
  await button(page, 'Back').click();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Edit drawing' }),
  ).toBeVisible();
});

test('MEDIA-07: every picture in the editor has Keep’s "Remove image" at its bottom-right, on hover or focus', async ({
  context,
  page,
}) => {
  const dialog = await openNoteWithPictures(context, page);
  const pictures = dialog.locator('img[src*="/api/attachments/"]');
  const remove = dialog.getByRole('button', { name: 'Remove image' });

  // Measured on keep.google.com: a 30px square, 2px corners, black at 80%,
  // 5px in from the picture's corner; out of sight until the pointer comes.
  await page.mouse.move(5, 5);
  await expect(remove.first()).toHaveCSS('opacity', '0');
  await expect(remove.first()).toHaveCSS('border-radius', '2px');
  await expect(remove.first()).toHaveCSS('background-color', /0\.8\)$/);
  await expect(remove.first()).toHaveCSS('transition', 'opacity 0.218s linear');
  await pictures.first().hover();
  // 75% while the pointer is on the picture, full on the control itself.
  await expect(remove.first()).toHaveCSS('opacity', '0.75');
  const p = await box(pictures.first());
  const r = await box(remove.first());
  expect(r).toMatchObject({ width: 30, height: 30 });
  near(r.x + r.width, p.x + p.width - 5);
  near(r.y + r.height, p.y + p.height - 5);
  await remove.first().hover();
  await expect(remove.first()).toHaveCSS('opacity', '1');

  await page.mouse.move(5, 5);
  // A keystroke first, so the focus that follows counts as the keyboard's.
  await page.keyboard.press('Shift');
  await remove.last().focus();
  await expect(remove.last()).toHaveCSS('opacity', '1');

  // Removing the first leaves the other; the card shows what is left.
  await pictures.first().hover();
  await remove.first().click();
  await expect(pictures).toHaveCount(1);
  await expect(pictures.first()).toHaveAttribute('alt', 'Image');
  await pictures.first().hover();
  await remove.first().click();
  await expect(pictures).toHaveCount(0);
});

test('MEDIA-09: "Image deleted" offers Undo, which puts the picture back in its place', async ({
  context,
  page,
}) => {
  const dialog = await openNoteWithPictures(context, page);
  const pictures = dialog.locator('img[src*="/api/attachments/"]');
  const [first, second] = await Promise.all([0, 1].map((i) => pictures.nth(i).getAttribute('src')));
  const deletes: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'DELETE' && r.url().includes('/api/attachments/')) deletes.push(r.url());
  });

  await pictures.first().hover();
  await dialog.getByRole('button', { name: 'Remove image' }).first().click();
  await expect(pictures).toHaveCount(1);
  // Keep's snackbar: 452×64, 30px in from the bottom-left, Undo and Dismiss.
  const snack = page.locator('output').filter({ hasText: 'Image deleted' });
  await expect(snack).toBeVisible();
  // Polled: it rises into its place.
  await expect.poll(() => box(snack)).toEqual({ x: 30, y: 806, width: 452, height: 64 });
  await expect(snack.getByRole('button', { name: 'Dismiss' })).toBeVisible();
  await snack.getByRole('button', { name: 'Undo' }).click();

  // Back first, as it was; the server never heard of it.
  await expect(pictures).toHaveCount(2);
  await expect(pictures.first()).toHaveAttribute('src', first ?? 'missing');
  await expect(pictures.last()).toHaveAttribute('src', second ?? 'missing');
  await expect(page.locator('output').getByText('Action undone')).toBeVisible();
  expect(deletes).toEqual([]);

  // Removed again and the snackbar closed by hand: now it goes, for good.
  await pictures.first().hover();
  await dialog.getByRole('button', { name: 'Remove image' }).first().click();
  await page.locator('output').getByRole('button', { name: 'Dismiss' }).click();
  await expect.poll(() => deletes.length).toBe(1);
  await page.reload();
  await expect(page.getByRole('dialog').locator('img[src*="/api/attachments/"]')).toHaveCount(1);
});

test('MEDIA-07: a drawing is removed the same way', async ({ context, page }) => {
  const res = await context.request.post('/api/notes', {
    data: { type: 'text', title: 'Doodle', bodyHtml: '<p>d</p>' },
  });
  const note = (await res.json()) as { id: string };
  await page.goto(`/?note=${note.id}`);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Add drawing' }).click();
  await drawStroke(page);
  await button(page, 'Back').click();

  const picture = dialog.locator('img[src*="/api/attachments/"]');
  await picture.hover();
  await dialog.getByRole('button', { name: 'Remove image' }).click();
  await expect(picture).toHaveCount(0);
});
