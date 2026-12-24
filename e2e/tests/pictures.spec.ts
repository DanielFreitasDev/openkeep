import { writeFileSync } from 'node:fs';
import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardRootByTitle,
  composeNote,
  openNoteCard,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';
import { solidPng } from './png.js';

/** Pictures dropped, pasted and on their way to the server (MATRIX PIC-01…PIC-03). */

const REFUSAL =
  'Can’t upload this file. We accept GIF, JPEG, JPG, PNG, WEBP files less than 10MB and 25 megapixels.';
const PNG = solidPng(400, 200, [30, 140, 90]);
const UPLOADS = '**/api/notes/*/attachments*';

const cover = (page: Page) => page.locator('[data-drop-cover]');
const pictures = (page: Page, where: string) => page.locator(`${where} img[alt^="Image"]`);

/** A file dragged from the desktop, as the browser itself reports one: no scripted event does. */
async function dragFrom(page: Page, info: TestInfo, name: string, content: Buffer | string) {
  const path = info.outputPath(name);
  writeFileSync(path, content);
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'dragEnter' | 'dragOver' | 'drop' | 'dragCancel', x: number, y: number) =>
    cdp.send('Input.dispatchDragEvent', {
      type,
      x,
      y,
      data: { items: [], files: [path], dragOperationsMask: 1 },
    });
  let at = { x: 0, y: 0 };
  return {
    over: async (x: number, y: number) => {
      at = { x, y };
      await send('dragEnter', x, y);
      await send('dragOver', x, y);
    },
    drop: () => send('drop', at.x, at.y),
    cancel: () => send('dragCancel', at.x, at.y),
  };
}

/** The middle of an element, near its top: a tall card may run past the window. */
async function spot(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`nothing at ${selector}`);
  return [box.x + box.width / 2, box.y + 20] as const;
}

/** The files of a copy, put into the field that has the focus. */
const paste = (page: Page, files: [name: string, type: string][], text = '') =>
  page.evaluate(
    ({ bytes, files, text }) => {
      // This package has no DOM lib; the page has the real thing.
      const dom = globalThis as unknown as Record<string, new (...args: unknown[]) => unknown>;
      const data = new dom.DataTransfer!() as {
        items: { add: (...args: unknown[]) => void };
      };
      for (const [name, type] of files) {
        data.items.add(new dom.File!([new Uint8Array(bytes)], name, { type }));
      }
      if (text) data.items.add(text, 'text/plain');
      const { document } = globalThis as unknown as {
        document: { activeElement: { dispatchEvent: (e: unknown) => void } };
      };
      document.activeElement.dispatchEvent(
        new dom.ClipboardEvent!('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    },
    { bytes: [...PNG], files, text },
  );

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('a picture dropped on a card goes into its note, which opens', async ({ page }, info) => {
  await composeNote(page, { title: 'Target', body: 'waits for a picture' });
  const file = await dragFrom(page, info, 'dot.png', PNG);

  await file.over(...(await spot(page, '[data-note-id]')));
  await expect(cardRootByTitle(page, 'Target').getByText('Drop images here')).toBeVisible();
  await expect(cover(page)).toHaveCount(1);

  await file.drop();
  await expect(cover(page)).toHaveCount(0);
  const note = await settledEditor(page);
  await expect(note.getByRole('textbox', { name: 'Title' })).toHaveValue('Target');
  await expect(note.locator('img[src*="/api/attachments/"]')).toBeVisible();
});

test('beside the notes the composer says where files go, and nothing is taken there', async ({
  page,
}, info) => {
  await composeNote(page, { title: 'Not a target', body: 'x' });
  const file = await dragFrom(page, info, 'dot.png', PNG);
  await file.over(1100, 640);
  await expect(page.locator('main [data-drop-cover]')).toHaveText('Drop images here');
  await expect(cardRootByTitle(page, 'Not a target').locator('[data-drop-cover]')).toHaveCount(0);
  await file.drop();
  await expect(cover(page)).toHaveCount(0);
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await expect(page.locator('main img[alt^="Image"]')).toHaveCount(0);

  // A drag that goes away leaves nothing behind.
  await file.over(...(await spot(page, '[data-note-id]')));
  await expect(cover(page)).toHaveCount(1);
  await file.cancel();
  await expect(cover(page)).toHaveCount(0);
});

test('the composer opens with what is dropped on it, and says what it cannot take', async ({
  page,
}, info) => {
  const composer = '[data-no-marquee][data-note-color]';
  const text = await dragFrom(page, info, 'notes.txt', 'not a picture');
  await text.over(...(await spot(page, composer)));
  await text.drop();
  await expect(page.locator('[data-snackbars]').getByText(REFUSAL)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeVisible();
  await expect(pictures(page, 'main')).toHaveCount(0);

  const png = await dragFrom(page, info, 'dot.png', PNG);
  await png.over(...(await spot(page, composer)));
  await png.drop();
  await expect(pictures(page, 'main')).toHaveCount(1);
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('[data-note-id] img[src*="/thumb"]')).toBeVisible();
});

test('an open note is the only target, and is not left for a file let go beside it', async ({
  page,
}, info) => {
  await composeNote(page, { title: 'Open one', body: 'x' });
  await openNoteCard(page, 'Open one');
  const note = await settledEditor(page);
  const file = await dragFrom(page, info, 'dot.png', PNG);
  await file.over(1100, 640);
  await expect(note.getByText('Drop images here')).toBeVisible();
  await expect(cover(page)).toHaveCount(1);
  await file.drop();
  await expect(cover(page)).toHaveCount(0);
  await expect(note.locator('img')).toHaveCount(0);

  const box = await note.boundingBox();
  await file.over((box?.x ?? 0) + 200, (box?.y ?? 0) + 60);
  await file.drop();
  await expect(note.locator('img[src*="/api/attachments/"]')).toBeVisible();
});

test('pictures are pasted into the title, the text and a list item', async ({ page }) => {
  await composeNote(page, { title: 'Paste here', body: 'before' });
  await openNoteCard(page, 'Paste here');
  const note = await settledEditor(page);
  const images = note.locator('img[alt^="Image"]');

  // The title takes the picture alone; a file it cannot keep is refused aloud.
  await note.getByRole('textbox', { name: 'Title' }).focus();
  await paste(page, [['a.png', 'image/png']], 'words that stay out');
  await expect(images).toHaveCount(1);
  await expect(note.getByRole('textbox', { name: 'Title' })).toHaveValue('Paste here');
  await paste(page, [['a.svg', 'image/svg+xml']]);
  await expect(page.locator('[data-snackbars]').getByText(REFUSAL)).toBeVisible();

  // The text takes the words that came with the picture as well.
  const body = note.locator('.tiptap');
  await body.click();
  await page.keyboard.press('End');
  await paste(page, [['b.png', 'image/png']], ' and after');
  await expect(images).toHaveCount(2);
  await expect(body).toHaveText('before and after');
  await paste(page, [['c.png', 'image/png']]);
  await expect(images).toHaveCount(3);
  await expect(body).toHaveText('before and after');

  await page.keyboard.press('Control+Shift+8');
  const item = note.getByRole('textbox', { name: 'List item' }).first();
  await expect(item).toBeFocused();
  await paste(page, [['d.png', 'image/png']]);
  await expect(images).toHaveCount(4);
  await expect(item).toHaveText('before and after');
});

test('a picture that does not get through says so, and “Retry” sends it', async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Bad line', body: 'x' });
  await openNoteCard(page, 'Bad line');
  const note = await settledEditor(page);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let broken = true;
  await context.route(UPLOADS, async (route) => {
    await held;
    if (broken) await route.fulfill({ status: 502, body: 'bad gateway' });
    else await route.continue();
  });

  const chooser = page.waitForEvent('filechooser');
  await note.getByRole('button', { name: 'Add image' }).click();
  await (await chooser).setFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  const picture = note.locator('img[alt^="Image"]');
  await expect(note.getByRole('status', { name: 'Uploading image' })).toBeVisible();
  await expect(picture).toHaveCSS('opacity', '0.3');

  release();
  await expect(note.getByText('Upload failed.')).toBeVisible({ timeout: 15_000 });
  await expect(note.getByRole('status', { name: 'Uploading image' })).toHaveCount(0);
  await expect(picture).toHaveCSS('opacity', '0.3');

  broken = false;
  await note.getByRole('button', { name: 'Retry' }).click();
  await expect(note.getByText('Upload failed.')).toHaveCount(0);
  await expect(picture).toHaveCSS('opacity', '1');
});

test('several pictures go in at once, and it is said how many', async ({ page }) => {
  await composeNote(page, { title: 'Many', body: 'x' });
  const card = cardRootByTitle(page, 'Many');
  await card.hover();
  const chooser = page.waitForEvent('filechooser');
  await card.getByRole('button', { name: 'Add image' }).click();
  await (await chooser).setFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: PNG },
    { name: 'b.png', mimeType: 'image/png', buffer: PNG },
    { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not one at all') },
  ]);
  await expect(card.locator('img[src*="/thumb"]')).toHaveCount(2);
  await expect(page.getByTestId('live-announcer')).toHaveText('2 images added');
  await expect(page.locator('[data-snackbars]').getByText(REFUSAL)).toBeVisible();
});
