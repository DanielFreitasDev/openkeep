import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { addPicture, button, CANVAS, drawStroke, px, savedDrawing } from './drawing-helpers.js';
import { composeNote, enableExtras, openNoteCard, signUpFreshUser } from './helpers.js';
import { goOffline, goOnline, installOfflineSwitch } from './local-data.js';
import { solidPng } from './png.js';

/**
 * A note's drawings as the pages of one editor, and what becomes of a page
 * when it is left (MATRIX DRAW-08). Keep's side was measured at 1440×900 on
 * 2026-12-23.
 */

test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ context, page }) => {
  await installOfflineSwitch(context);
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

const pager = (page: Page) => page.getByTestId('drawing-pager');
const pictures = (page: Page) =>
  page.getByRole('dialog').locator('img[src*="/api/attachments/"], img[src^="blob:"]');
const spoken = (page: Page) => page.getByTestId('live-announcer');
const snackbar = (page: Page, text: string) =>
  page.locator('[data-snackbars] output:not([data-leaving])').filter({ hasText: text });

async function newDrawing(page: Page) {
  await button(page, 'New note with drawing').click();
  await expect(page.locator(CANVAS)).toBeVisible();
}

async function fromMenu(page: Page, item: string) {
  await button(page, 'More Options').click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/** The only note of the account, as the server has it. */
async function onServer(context: BrowserContext) {
  const [note] = (await (await context.request.get('/api/notes')).json()) as {
    id: string;
    labelIds: string[];
    attachments: { id: string; width: number; height: number }[];
  }[];
  return note;
}

/** How many strokes each of the note's drawings has on the server, in their order. */
async function strokesOnServer(context: BrowserContext) {
  const drawings = (await onServer(context))?.attachments ?? [];
  return Promise.all(
    drawings.map(async ({ id }) => (await savedDrawing(context, id)).strokes.length),
  );
}

test('pages turn both ways and go round, and a new one goes right after the one before it', async ({
  context,
  page,
}) => {
  await newDrawing(page);
  await drawStroke(page);
  // One drawing needs no pager.
  await expect(pager(page)).toHaveCount(0);

  await fromMenu(page, 'New drawing');
  await expect(pager(page)).toContainText('Drawing 2/2');
  await expect(spoken(page)).toHaveText('New Drawing Opened');
  await drawStroke(page);
  await drawStroke(page, 0, 60);
  // It makes room for the hand, and is back a second after it.
  await expect(pager(page)).toBeHidden();
  await expect(pager(page)).toBeVisible();

  await button(page, 'Previous').click();
  await expect(pager(page)).toContainText('Drawing 1/2');
  await expect(spoken(page)).toHaveText('Previous Drawing Opened');
  await button(page, 'New').click();
  await expect(pager(page)).toContainText('Drawing 2/3');
  for (const dy of [-60, 0, 60]) await drawStroke(page, 0, dy);
  await expect(pager(page)).toBeVisible();

  await button(page, 'Next').click();
  await expect(pager(page)).toContainText('Drawing 3/3');
  await expect(spoken(page)).toHaveText('Next Drawing Opened');
  await button(page, 'Next').click();
  await expect(pager(page)).toContainText('Drawing 1/3');
  await button(page, 'Previous').click();
  await expect(pager(page)).toContainText('Drawing 3/3');

  await button(page, 'Back').click();
  await expect(pictures(page)).toHaveCount(3);
  await expect.poll(() => strokesOnServer(context)).toEqual([1, 3, 2]);
});

test('the pager stands where Keep’s does', async ({ page }) => {
  await newDrawing(page);
  await drawStroke(page);
  await fromMenu(page, 'New drawing');
  await expect(pager(page)).toContainText('Drawing 2/2');
  await page.evaluate('document.fonts.ready');
  const boxes = await Promise.all(
    ['Delete', 'Previous', 'Next', 'New'].map((name) =>
      pager(page).getByRole('button', { name, exact: true }).boundingBox(),
    ),
  );
  const [bin, previous, next, plus] = boxes;
  for (const round of [bin, plus]) {
    expect([px(round?.width), px(round?.height), round?.y]).toEqual([35, 35, 842.5]);
  }
  for (const arrow of [previous, next]) {
    expect([px(arrow?.width), px(arrow?.height), px(arrow?.y)]).toEqual([40, 40, 840]);
  }
  // 10px between the plates, and the whole of it in the middle of the window.
  expect((previous?.x ?? 0) - (bin?.x ?? 0)).toBe(45);
  expect((plus?.x ?? 0) - (next?.x ?? 0)).toBe(50);
  expect(((bin?.x ?? 0) + (plus?.x ?? 0) + 35) / 2).toBeCloseTo(720, 0);
});

test('each page keeps its own undo while the editor is open', async ({ page }) => {
  await newDrawing(page);
  await drawStroke(page);
  await fromMenu(page, 'New drawing');
  await expect(pager(page)).toContainText('Drawing 2/2');
  await expect(button(page, 'Undo')).toBeDisabled();
  await button(page, 'Previous').click();
  await expect(pager(page)).toContainText('Drawing 1/2');
  await button(page, 'Undo').click();
  await expect(button(page, 'Undo')).toBeDisabled();
  await button(page, 'Redo').click();
  await button(page, 'Back').click();

  // A drawing opened later has nothing to take back.
  await page.getByRole('dialog').getByRole('button', { name: 'Edit drawing' }).first().click();
  await expect(pager(page)).toContainText('Drawing 1/2');
  await expect(button(page, 'Undo')).toBeDisabled();
});

test('a deleted page comes back in its place, and opens', async ({ context, page }) => {
  await newDrawing(page);
  await drawStroke(page);
  await fromMenu(page, 'New drawing');
  await expect(pager(page)).toContainText('Drawing 2/2');
  await drawStroke(page);
  await drawStroke(page, 0, 60);
  await fromMenu(page, 'New drawing');
  await expect(pager(page)).toContainText('Drawing 3/3');
  for (const dy of [-60, 0, 60]) await drawStroke(page, 0, dy);
  await expect(pager(page)).toBeVisible();
  await button(page, 'Previous').click();
  await expect(pager(page)).toContainText('Drawing 2/3');

  await button(page, 'Delete').click();
  await expect(pager(page)).toContainText('Drawing 1/2');
  await snackbar(page, 'Drawing deleted').getByRole('button', { name: 'Undo' }).click();
  await expect(pager(page)).toContainText('Drawing 2/3');
  await expect(snackbar(page, 'Action undone')).toBeVisible();
  await button(page, 'Back').click();
  await expect.poll(() => strokesOnServer(context)).toEqual([1, 2, 3]);
});

test('deleting the only page leads back to the note, and Undo puts it back there', async ({
  context,
  page,
}) => {
  await newDrawing(page);
  await drawStroke(page);
  await fromMenu(page, 'Delete current drawing');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Drawing deleted')).toBeAttached();
  await expect(pictures(page)).toHaveCount(0);
  await snackbar(page, 'Drawing deleted').getByRole('button', { name: 'Undo' }).click();
  await expect(pictures(page)).toHaveCount(1);
  await expect.poll(() => strokesOnServer(context)).toEqual([1]);
});

test('over a photo, what is deleted is an image', async ({ page }) => {
  await composeNote(page, { title: 'Photo' });
  await openNoteCard(page, 'Photo');
  await addPicture(page, page.getByRole('dialog'), solidPng(300, 200, [40, 120, 200]));
  await pictures(page).click();
  await button(page, 'Edit drawing').click();
  await expect(page.locator(CANVAS)).toBeVisible();
  await drawStroke(page);
  await fromMenu(page, 'Delete current drawing');
  await expect(pictures(page)).toHaveCount(0);
  await snackbar(page, 'Image deleted').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Edit drawing' })).toHaveCount(
    1,
  );
});

test('the paper goes on under the ink, and the note shows the whole width of it', async ({
  context,
  page,
}) => {
  await newDrawing(page);
  await drawStroke(page, 0, -300);
  await expect(spoken(page)).toHaveText('');
  // The stroke ends 780px down the 844 of the window's paper.
  await drawStroke(page, 0, 318);
  await expect(spoken(page)).toHaveText('Canvas expanded downwards.');
  await button(page, 'Back').click();
  await expect(pictures(page)).toHaveCount(1);
  await expect.poll(async () => (await onServer(context))?.attachments.length).toBe(1);

  const [picture] = (await onServer(context))?.attachments ?? [];
  // As wide as the page, with four fifths of a window under the ink (Keep).
  const { width, height, strokes } = await savedDrawing(context, picture?.id ?? '');
  const inkEnd = Math.max(...strokes.flatMap((s) => s.points.filter((_, i) => i % 2 === 1)));
  expect(width).toBe(1440);
  // Stored without the paper that was only there to be drawn on.
  expect(height).toBeGreaterThanOrEqual(844);
  expect(height).toBeLessThan(inkEnd + 90);
  const shape = (picture?.height ?? 0) / (picture?.width ?? 1);
  expect(shape).toBeCloseTo((inkEnd + 0.8 * 844) / 1440, 2);
});

test('the note’s picture is on Keep’s grey paper, without the ruling', async ({ page }) => {
  await newDrawing(page);
  await button(page, 'Open grid options').first().click();
  await page.getByRole('menuitemradio', { name: 'Square' }).click();
  await drawStroke(page);
  await button(page, 'Back').click();
  await expect(pictures(page)).toHaveCount(1);
  const colours = await pictures(page).evaluate(async (img) => {
    const { src } = img as unknown as { src: string };
    const g = globalThis as unknown as {
      createImageBitmap(b: unknown): Promise<{ width: number }>;
      OffscreenCanvas: new (
        w: number,
        h: number,
      ) => {
        getContext(kind: '2d'): {
          drawImage(b: unknown, x: number, y: number): void;
          getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> };
        };
      };
    };
    const bitmap = await g.createImageBitmap(await (await fetch(src)).blob());
    const ctx = new g.OffscreenCanvas(bitmap.width, 40).getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, 40);
    const seen = new Set<string>();
    for (let i = 0; i < data.length; i += 4) seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    return [...seen];
  });
  // Forty rows at the top of the page, above the ink: paper, and not a line on it.
  expect(colours).toEqual(['250,250,250']);
});

test('a ruling alone is not a drawing', async ({ page }) => {
  await newDrawing(page);
  await button(page, 'Open grid options').first().click();
  await page.getByRole('menuitemradio', { name: 'Dots' }).click();
  await button(page, 'Back').click();
  await expect(snackbar(page, 'Drawing deleted')).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(pictures(page)).toHaveCount(0);
});

test('Escape closes the drawing and the note under it, with the ink safe', async ({
  context,
  page,
}) => {
  await newDrawing(page);
  // The editor has the focus, and nothing under it can take it.
  await expect(page.getByRole('region', { name: 'Drawing' })).toBeFocused();
  await expect(page.locator('main')).toHaveAttribute('id', 'main-content');
  await expect(page.locator('[inert] #main-content')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(button(page, 'Back')).toBeFocused();
  await drawStroke(page);

  // Without the extras Ctrl+Z is not the drawing's, as on Keep.
  await page.keyboard.press('Control+z');
  await expect(button(page, 'Undo')).toBeEnabled();

  await page.keyboard.press('Escape');
  await expect(page.locator(CANVAS)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('[data-note-id] img')).toHaveCount(1);
  await expect(button(page, 'New note with drawing')).toBeFocused();
  await expect.poll(() => strokesOnServer(context)).toEqual([1]);
});

test('with extras, Ctrl+Z and Ctrl+Y walk the drawing’s history', async ({ context, page }) => {
  await enableExtras(context);
  await page.reload();
  await newDrawing(page);
  await drawStroke(page);
  await page.keyboard.press('Control+z');
  await expect(button(page, 'Undo')).toBeDisabled();
  await page.keyboard.press('Control+y');
  await expect(button(page, 'Undo')).toBeEnabled();
});

test('the browser’s Back keeps what was drawn', async ({ context, page }) => {
  await composeNote(page, { title: 'Host' });
  await openNoteCard(page, 'Host');
  await page.getByRole('dialog').getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Add drawing' }).click();
  await expect(page.locator(CANVAS)).toBeVisible();
  await drawStroke(page);
  await page.goBack();
  await expect(page.locator(CANVAS)).toHaveCount(0);
  await expect(pictures(page)).toHaveCount(1);
  await expect.poll(() => strokesOnServer(context)).toEqual([1]);
});

test('leaving a drawing before it has loaded leaves it as it was', async ({ context, page }) => {
  await newDrawing(page);
  await drawStroke(page);
  await button(page, 'Back').click();
  await expect.poll(() => strokesOnServer(context)).toEqual([1]);
  await page.reload();

  let asked = 0;
  await page.route('**/api/attachments/*/drawing*', async (route) => {
    asked++;
    if (route.request().method() === 'GET') await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.getByRole('dialog').getByRole('button', { name: 'Edit drawing' }).click();
  await expect(page.getByRole('region', { name: 'Drawing' })).toBeVisible();
  await expect.poll(() => asked).toBeGreaterThan(0);
  await button(page, 'Back').click();
  await expect(pictures(page)).toHaveCount(1);
  await page.waitForTimeout(2000);
  expect(await strokesOnServer(context)).toEqual([1]);
});

test('without a connection a drawing is on its note at once, and is sent once there is one', async ({
  context,
  page,
}) => {
  await newDrawing(page);
  await expect.poll(async () => (await onServer(context))?.id).toBeTruthy();
  await goOffline(context, page);
  await drawStroke(page);
  await button(page, 'Back').click();
  await expect(pictures(page)).toHaveCount(1);

  // Its ink is on this device, so it opens again, and can be drawn on.
  await page.getByRole('dialog').getByRole('button', { name: 'Edit drawing' }).click();
  await drawStroke(page, 0, 60);
  await button(page, 'Back').click();
  await expect(pictures(page)).toHaveCount(1);

  // Loaded again, still without a connection: it is as it was left.
  await page.reload();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit drawing' }).click();
  await expect(page.locator(CANVAS)).toBeVisible();
  await button(page, 'Back').click();

  await goOnline(context, page);
  await expect.poll(() => strokesOnServer(context)).toEqual([2]);
});

test('a drawing reloaded in the middle of its upload opens with its ink', async ({
  context,
  page,
}) => {
  await context.route('**/api/notes/*/drawings*', (route) => route.abort('connectionreset'));
  await newDrawing(page);
  await drawStroke(page);
  await fromMenu(page, 'New drawing');
  await expect(pager(page)).toContainText('Drawing 2/2');
  await button(page, 'Previous').click();
  await expect(pager(page)).toContainText('Drawing 1/2');

  // The address still says that this is a new page: what is waiting to be sent
  // must be on the note before anybody looks.
  await page.reload();
  await expect(pager(page)).toContainText('Drawing 1/2');
  await expect(page.locator(CANVAS)).toBeVisible();
  await drawStroke(page, 0, 60);
  await context.unroute('**/api/notes/*/drawings*');
  await button(page, 'Back').click();
  await expect.poll(() => strokesOnServer(context), { timeout: 20_000 }).toEqual([2, 0]);
});

test('a drawing whose ink is elsewhere is shown without a connection, and says why', async ({
  context,
  page,
}) => {
  await newDrawing(page);
  await drawStroke(page);
  await button(page, 'Back').click();
  await expect.poll(() => strokesOnServer(context)).toEqual([1]);
  await page.reload();
  await expect(pictures(page)).toHaveCount(1);
  await goOffline(context, page);
  await page.getByRole('dialog').getByRole('button', { name: 'Edit drawing' }).click();
  await expect(snackbar(page, 'This drawing will be available when you go online.')).toBeVisible();
  await expect(page.locator(CANVAS)).toHaveCount(0);
  await expect(button(page, 'Edit drawing')).toHaveCount(0);
});

test('a drawing started on a label’s page has the label', async ({ context, page }) => {
  const res = await context.request.post('/api/labels', { data: { name: 'Sketches' } });
  const { id } = (await res.json()) as { id: string };
  await page.getByRole('link', { name: 'Sketches' }).click();
  // Not just its heading: the board, with its own composer, is there until the view is.
  await expect(page.getByText('No notes with this label yet')).toBeVisible();
  await newDrawing(page);
  await drawStroke(page);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await onServer(context))?.labelIds).toEqual([id]);
  await expect(page.locator('[data-note-id] img')).toHaveCount(1);

  // Nothing drawn, nothing left behind, label or not.
  await newDrawing(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-note-id]')).toHaveCount(1);
});

test('a stylus takes the ink over, and fingers move the paper', async ({ context, page }) => {
  await newDrawing(page);
  const cdp = await context.newCDPSession(page);
  const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      pointerType: 'pen',
    });
  await button(page, 'More Options').click();
  await expect(page.getByRole('menuitem')).toHaveCount(3);
  await page.keyboard.press('Escape');

  await pen('mousePressed', 500, 300);
  for (let i = 1; i <= 10; i++) await pen('mouseMoved', 500 + i * 20, 300);
  await pen('mouseReleased', 700, 300);
  const notice = snackbar(page, 'Stylus detected. Pan with Touch is enabled.');
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Got it' }).click();
  await expect(notice).toHaveCount(0);

  const finger = async (fromY: number, toY: number) => {
    const at = (y: number) => [{ x: 900, y }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(fromY) });
    for (let i = 1; i <= 8; i++) {
      const y = fromY + ((toY - fromY) * i) / 8;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(y) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await finger(500, 650);
  await fromMenu(page, 'Draw with Touch');
  await finger(500, 650);
  await button(page, 'More Options').click();
  await expect(page.getByRole('menuitem').last()).toHaveText('Pan with Touch');
  await page.keyboard.press('Escape');
  await button(page, 'Back').click();
  // The stylus's, and the finger's only once it was told to draw.
  await expect.poll(() => strokesOnServer(context)).toEqual([2]);
});

test('a page that is full stops the ink until something goes', async ({ context, page }) => {
  await composeNote(page, { title: 'Full' });
  const note = await onServer(context);
  // Keep stops at 95% of what it can store; here that is 9,000 strokes. All
  // but one are out of the eraser's way.
  const dot = (x: number, y: number) => ({
    tool: 'pen',
    color: '#000000',
    size: 2,
    points: [x, y],
  });
  const strokes = [dot(300, 300), ...Array.from({ length: 8999 }, (_, i) => dot(900, i / 30))];
  const drawing = { version: 1, width: 1440, height: 844, background: 'none', strokes };
  const res = await context.request.post(`/api/notes/${note?.id}/drawings`, {
    multipart: {
      drawing: JSON.stringify(drawing),
      file: {
        name: 'd.png',
        mimeType: 'image/png',
        buffer: solidPng(144, 84, [250, 250, 250]),
      },
    },
    headers: { 'x-forwarded-for': '10.8.0.1' },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  await page.reload();
  await openNoteCard(page, 'Full');
  await page.getByRole('dialog').getByRole('button', { name: 'Edit drawing' }).click();

  const full = snackbar(page, 'This drawing has reached the size limit.');
  await expect(full.getByRole('button', { name: 'Add drawing' })).toBeVisible();
  for (const tool of ['Calligraphy Tool', 'Marker Tool', 'Highlighter Tool']) {
    await expect(button(page, tool)).toBeDisabled();
    await expect(button(page, `Open ${tool} Color and Size Selector`)).toBeDisabled();
  }
  await expect(button(page, 'Eraser Tool')).toHaveAttribute('aria-pressed', 'true');

  // One less, and there is room for a little more: the pen is back in hand.
  await page.mouse.move(300, 356);
  await page.mouse.down();
  await page.mouse.move(303, 356);
  await page.mouse.up();
  await expect(
    snackbar(page, 'This drawing is close to the size limit. Consider adding a new drawing'),
  ).toBeVisible();
  await expect(full).toHaveCount(0);
  await expect(button(page, 'Calligraphy Tool')).toHaveAttribute('aria-pressed', 'true');

  await snackbar(page, 'close to the size limit').getByRole('button').click();
  await expect(pager(page)).toContainText('Drawing 2/2');
  await expect(page.locator('[data-snackbars] output')).toHaveCount(0);
});

test('in its card the editor keeps its notices to itself', async ({ context, page }) => {
  await context.request.patch('/api/settings', { data: { dismissedTips: [] } });
  await page.reload();
  await newDrawing(page);
  await button(page, 'Fullscreen Mode').click();
  const tip = snackbar(page, 'Taking long notes?');
  await page.evaluate('document.fonts.ready');
  const place = async () => {
    const box = await tip.boundingBox();
    return [px(box?.x), px(box?.width), px((box?.y ?? 0) + (box?.height ?? 0))];
  };
  // 30px in from the card's corner, not the window's.
  await expect.poll(place).toEqual([350, 452, 720]);
  await button(page, 'Fullscreen Mode').click();
  await expect.poll(place).toEqual([30, 452, 870]);
});
