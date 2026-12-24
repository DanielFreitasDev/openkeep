import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { drawStroke } from './drawing-helpers.js';
import {
  cardByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';

/**
 * Keep's "Grab image text" and search inside pictures, against the real
 * Tesseract the API runs (MEDIA_ENV in media-env.ts). The pictures are the
 * ones the Keep reference was measured with.
 */
const fixture = (name: string) =>
  readFileSync(new URL(`../../apps/server/test/fixtures/media/${name}`, import.meta.url));

/**
 * The words with or without the Portuguese pack: CI installs it and reads
 * `pão`/`maçã`; a machine with only the English pack reads `pao`/`maca`.
 */
const LINES = [
  'OKP teste OCR',
  /^Caf[eé] com p[aã]o de queijo$/,
  /^A[cç][uú]car, ma[cç][aãá] e feij[aã]o$/,
  'Total: R$ 42,50',
];

async function attachImage(page: Page, name: string) {
  const dialog = page.getByRole('dialog');
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Add image' }).click();
  await (await chooser).setFiles({ name, mimeType: 'image/png', buffer: fixture(name) });
  await expect(dialog.locator('img[src*="/api/attachments/"]')).toBeVisible();
}

const body = (page: Page) => page.getByRole('dialog').locator('.tiptap');

/**
 * Opens the editor's More menu and waits for it: an assertion that something is
 * absent from a menu that has not opened yet passes vacuously, and the Escape
 * meant for the menu then closes the editor instead.
 */
async function openMore(page: Page) {
  await page.getByRole('dialog').getByRole('button', { name: 'More', exact: true }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  return menu;
}

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context, 'OCR User', { tips: true });
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  // The board's own one-time card stays out of the way of this file's band.
  await context.request.patch('/api/settings', {
    // One tip at a time (Keep): the others would take the undo tip's turn.
    data: { dismissedTips: ['dark-theme-promo', 'list-indent', 'pin-notes', 'quick-labels'] },
  });
});

test("Keep's More menu offers Grab image text only for a note with a picture, in Keep's place", async ({
  page,
}) => {
  await composeNote(page, { title: 'Receipt', body: '' });
  await openNoteCard(page, 'Receipt');
  let menu = await openMore(page);
  await expect(menu.getByRole('menuitem', { name: 'Grab image text' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole('dialog')).toBeVisible();

  await attachImage(page, 'ocr-pt.png');
  menu = await openMore(page);
  // Keep's items in Keep's order. The e2e instance has a (fake) Google client,
  // so "Copy to Google Docs" sits where Keep has it, after Grab image text.
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Add label',
    'Add drawing',
    'Make a copy',
    'Show checkboxes',
    'Grab image text',
    'Copy to Google Docs',
    'Version history',
    'Delete note',
  ]);
});

test('a note with only a drawing offers Grab image text too, as Keep does', async ({ page }) => {
  await composeNote(page, { title: 'Sketch', body: '' });
  await openNoteCard(page, 'Sketch');
  await (await openMore(page)).getByRole('menuitem', { name: 'Add drawing' }).click();
  await drawStroke(page);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Edit drawing' }),
  ).toBeVisible();
  const menu = await openMore(page);
  await expect(menu.getByRole('menuitem', { name: 'Grab image text' })).toBeVisible();
});

test('grabs the text to the end of the note, announces it, raises the undo tip, and undo takes it back', async ({
  page,
}) => {
  await composeNote(page, { title: 'Receipt', body: 'Shopping' });
  await openNoteCard(page, 'Receipt');
  await attachImage(page, 'ocr-pt.png');

  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && /\/api\/notes\/[^/]+$/.test(r.url()),
  );
  await (await openMore(page)).getByRole('menuitem', { name: 'Grab image text' }).click();

  // One paragraph per line read, after what was already there.
  const paragraphs = body(page).locator('p');
  await expect(paragraphs).toHaveText(['Shopping', ...LINES]);
  // Keep says it twice: a snackbar for the eye, then "New text appended".
  await expect(page.locator('output').getByText('Image text grabbed')).toBeVisible();
  const live = page.getByRole('dialog').locator('[aria-live="polite"].sr-only');
  await expect(live.locator('p')).toHaveText(['Image text grabbed', 'New text appended']);

  // Keep's one-time band follows, under the bar ("Ctrl+Z", ⌘ on a Mac).
  const tip = page
    .getByRole('dialog')
    .getByText('You can undo and redo changes with Ctrl+Z and Ctrl+Y.');
  await expect(tip).toBeVisible();

  // The words went through the normal edit path: saved to the server …
  const patch = await saved;
  expect(patch.request().postDataJSON().bodyHtml).toContain('Total: R$ 42,50');

  // … and undoable.
  const undo = page.getByRole('dialog').getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(paragraphs).toHaveText(['Shopping']);

  // This band's own "Got it": a text note of an account with no pinned note
  // also shows Keep's pin band at the top, with a "Got it" of its own.
  await tip.locator('..').getByRole('button', { name: 'Got it' }).click();
  await expect(tip).toHaveCount(0);

  // Repeating the action inserts the words again (Keep does too), and the
  // retired tip does not come back.
  await (await openMore(page)).getByRole('menuitem', { name: 'Grab image text' }).click();
  await expect(paragraphs).toHaveText(['Shopping', ...LINES]);
  await expect(tip).toHaveCount(0);

  // Editing afterwards is plain editing.
  await body(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' total');
  await expect(paragraphs.last()).toHaveText('Total: R$ 42,50 total');
});

test('an empty note becomes the lines, with no blank paragraph in front', async ({ page }) => {
  await composeNote(page, { title: 'Only picture', body: '' });
  await openNoteCard(page, 'Only picture');
  await attachImage(page, 'ocr-pt.png');
  await (await openMore(page)).getByRole('menuitem', { name: 'Grab image text' }).click();
  await expect(body(page).locator('p')).toHaveText(LINES);
});

const CANT_GRAB = 'Can’t grab image text. Try again later.';

test('a picture without text gets Keep’s message and changes nothing', async ({ page }) => {
  await composeNote(page, { title: 'Blank picture', body: 'Keep me' });
  await openNoteCard(page, 'Blank picture');
  await attachImage(page, 'no-text.png');
  await (await openMore(page)).getByRole('menuitem', { name: 'Grab image text' }).click();
  // Keep's snackbar for the eye, the note's own live region for a screen
  // reader (the modal hides everything outside it from assistive technology).
  await expect(page.locator('output').getByText(CANT_GRAB)).toBeVisible();
  await expect(page.getByRole('dialog').locator('[aria-live="polite"].sr-only')).toHaveText(
    CANT_GRAB,
  );
  await expect(body(page).locator('p')).toHaveText(['Keep me']);
  await expect(
    page.getByRole('dialog').getByText('You can undo and redo changes with Ctrl+Z and Ctrl+Y.'),
  ).toHaveCount(0);
});

test('one picture without text stops the whole grab, as on Keep', async ({ page }) => {
  await composeNote(page, { title: 'Two pictures', body: 'Keep me' });
  await openNoteCard(page, 'Two pictures');
  await attachImage(page, 'ocr-search.png');
  await attachImage(page, 'no-text.png');
  await (await openMore(page)).getByRole('menuitem', { name: 'Grab image text' }).click();
  await expect(page.locator('output').getByText(CANT_GRAB)).toBeVisible();
  await expect(body(page).locator('p')).toHaveText(['Keep me']);
});

test('offline, the words already read come from the device, as on Keep', async ({
  context,
  page,
}) => {
  // Keep grabs them too, in the seconds before it notices; with the extras on the
  // menu stays live for as long as the connection is gone.
  await enableExtras(context);
  await page.reload();
  await composeNote(page, { title: 'Read already', body: 'Shelf' });
  await openNoteCard(page, 'Read already');
  await attachImage(page, 'ocr-search.png');
  // The background read lands on this device before the network goes.
  await expect
    .poll(
      async () => {
        const notes = (await (await context.request.get('/api/notes')).json()) as {
          title: string;
          attachments: { textStatus: string | null }[];
        }[];
        return notes.find((n) => n.title === 'Read already')?.attachments[0]?.textStatus;
      },
      { timeout: 20_000 },
    )
    .toBe('done');
  // A fresh board brings the read text in with the notes.
  await page.goto('/');
  await openNoteCard(page, 'Read already');
  await context.setOffline(true);
  try {
    await (await openMore(page)).getByRole('menuitem', { name: 'Grab image text' }).click();
    await expect(body(page).locator('p')).toHaveText(['Shelf', 'Xilofone azulado', 'Quiabo 2026']);
    await expect(page.locator('output').getByText('Image text grabbed')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test('search finds a note by a word that only its picture holds, until the picture goes', async ({
  page,
}) => {
  await composeNote(page, { title: 'Market', body: 'weekend' });
  await openNoteCard(page, 'Market');
  await attachImage(page, 'ocr-search.png');
  await page.keyboard.press('Escape');

  const search = page.getByRole('textbox', { name: 'Search' });
  await search.click();
  // The picture is read in the background after the upload; the result shows
  // up once the read lands (Keep takes about a minute, this a few seconds).
  await search.fill('xilofone');
  await expect(cardByTitle(page, 'Market')).toBeVisible({ timeout: 20_000 });
  await search.fill('azulado quiabo');
  await expect(cardByTitle(page, 'Market')).toBeVisible();

  await page.getByRole('button', { name: 'Clear search' }).click();
  await openNoteCard(page, 'Market');
  const dialog = page.getByRole('dialog');
  await dialog.locator('img[src*="/api/attachments/"]').hover();
  await dialog.getByRole('button', { name: 'Remove image' }).click();
  await expect(dialog.locator('img[src*="/api/attachments/"]')).toHaveCount(0);
  // No Undo wanted: closing "Image deleted" sends the deletion now.
  await page.locator('output').getByRole('button', { name: 'Dismiss' }).click();
  await page.keyboard.press('Escape');

  await search.click();
  await search.fill('xilofone');
  await expect(cardByTitle(page, 'Market')).toHaveCount(0);
});

test('in a list note the lines become new items at the end', async ({ page }) => {
  await page.getByRole('button', { name: 'New list' }).click();
  const titleField = page.getByLabel('Title', { exact: true });
  await titleField.click();
  await titleField.pressSequentially('Pantry');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('Rice');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
  await openNoteCard(page, 'Pantry');
  await attachImage(page, 'ocr-search.png');
  await (await openMore(page)).getByRole('menuitem', { name: 'Grab image text' }).click();
  const items = page.getByRole('dialog').getByRole('textbox', { name: 'List item' });
  const values = () => items.evaluateAll((els) => els.map((el) => el.textContent ?? ''));
  await expect.poll(values).toEqual(['Rice', 'Xilofone azulado', 'Quiabo 2026']);
  await page.getByRole('dialog').getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(values).toEqual(['Rice']);
});

test('an engine failure says so and leaves the note alone', async ({ page }) => {
  await composeNote(page, { title: 'Engine down', body: 'Untouched' });
  await openNoteCard(page, 'Engine down');
  await attachImage(page, 'ocr-pt.png');
  // What the API answers when Tesseract fails on a picture.
  await page.route('**/image-text', (route) =>
    route.fulfill({
      status: 502,
      contentType: 'application/problem+json',
      body: JSON.stringify({
        type: 'about:blank',
        title: "Couldn't read the text",
        status: 502,
        code: 'media_text_failed',
      }),
    }),
  );
  await (await openMore(page)).getByRole('menuitem', { name: 'Grab image text' }).click();
  await expect(page.locator('output').getByText(CANT_GRAB)).toBeVisible();
  await expect(body(page).locator('p')).toHaveText(['Untouched']);
});
