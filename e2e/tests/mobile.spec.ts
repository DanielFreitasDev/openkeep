import { randomUUID } from 'node:crypto';
import type { BrowserContext } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { cardByTitle, enableExtras, signUpFreshUser } from './helpers.js';

/**
 * The phone layout modeled on Keep's Android app (max-md): search pill, 2-up
 * grid, create FAB, full-screen editor with bottom sheets, long-press
 * selection. It is an OpenKeep extra; without extras a narrow window keeps
 * Keep web's own layout (`narrow.spec.ts`).
 */
test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });

async function seedNote(context: BrowserContext, note: { title: string; bodyHtml?: string }) {
  const res = await context.request.post('/api/notes', {
    data: {
      id: randomUUID(),
      type: 'text',
      title: note.title,
      bodyHtml: note.bodyHtml ?? '',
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
  await enableExtras(context);
  await page.goto('/');
  // Exact: until settings load the page can still show the composer's "New
  // note with drawing/image" buttons.
  await expect(page.getByRole('button', { name: 'New note', exact: true })).toBeVisible();
});

test('home shows the search pill and FAB instead of the composer', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Search your notes' })).toBeVisible();
  await expect(page.getByLabel('Take a note…')).toBeHidden();
});

test('FAB → Text opens the full-screen editor; back saves the note', async ({ page }) => {
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await expect(page).toHaveURL(/#NOTE\/[0-9a-f-]{36}/);
  // isNew focuses the body, so typing lands in the note text.
  await page.keyboard.type('typed on the phone');
  await page.getByRole('dialog').getByLabel('Title', { exact: true }).fill('Phone note');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(cardByTitle(page, 'Phone note')).toBeVisible();
  await expect(page.getByText('typed on the phone')).toBeVisible();
});

test('an untouched FAB note is discarded on back', async ({ page }) => {
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await expect(page).toHaveURL(/new=true/);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByText('Empty note discarded')).toBeVisible();
  await expect(page.getByText('Empty note', { exact: true })).toHaveCount(0);
});

test('FAB → List creates a checklist note', async ({ page }) => {
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('List item').first().click();
  await page.keyboard.type('bread');
  await dialog.getByLabel('Title', { exact: true }).fill('Phone list');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(cardByTitle(page, 'Phone list')).toBeVisible();
  await expect(page.getByText('bread')).toBeVisible();
});

test('search pill routes to /search and filters instantly', async ({ context, page }) => {
  await seedNote(context, { title: 'Oracle account', bodyHtml: '<p>user</p>' });
  await seedNote(context, { title: 'Groceries', bodyHtml: '<p>milk</p>' });
  await page.reload();
  await page.getByRole('button', { name: 'Search your notes' }).click();
  await expect(page).toHaveURL(/#search/);
  await page.getByPlaceholder('Search your notes').fill('oracle');
  await expect(cardByTitle(page, 'Oracle account')).toBeVisible();
  await expect(cardByTitle(page, 'Groceries')).toBeHidden();
});

test('drawer covers the top bar, has Settings, and closes on navigation', async ({ page }) => {
  const nav = page.getByRole('navigation');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect(nav.getByText('Settings')).toBeVisible();
  await nav.getByRole('link', { name: 'Archive' }).click();
  await expect(page).toHaveURL(/#archive/);
  await expect(nav.getByText('Settings')).toBeHidden();
});

test('long-press (touch) selects a card', async ({ context, page }) => {
  await seedNote(context, { title: 'Pressme', bodyHtml: '<p>hold</p>' });
  await page.reload();
  const card = cardByTitle(page, 'Pressme');
  await card.dispatchEvent('pointerdown', {
    pointerType: 'touch',
    clientX: 120,
    clientY: 240,
    isPrimary: true,
  });
  await page.waitForTimeout(700);
  await card.dispatchEvent('pointerup', { pointerType: 'touch' });
  await expect(page.getByTestId('selection-bar')).toBeVisible();
  await expect(page.getByText('1 selected')).toBeVisible();
});

test('a card focused from the keyboard keeps its ring here, where it shows no actions', async ({
  context,
  page,
}) => {
  await seedNote(context, { title: 'Focus me', bodyHtml: '<p>ring</p>' });
  await page.reload();
  const card = cardByTitle(page, 'Focus me');
  await card.focus();
  await expect(card).toBeFocused();
  await expect(card).not.toHaveCSS('box-shadow', 'none');
});

test('editor bottom bar: more sheet shows Edited and deletes the note', async ({
  context,
  page,
}) => {
  await seedNote(context, { title: 'Sheet note', bodyHtml: '<p>content</p>' });
  await page.reload();
  await cardByTitle(page, 'Sheet note').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'More' }).filter({ visible: true }).click();
  await expect(page.getByText(/^Edited/).filter({ visible: true })).toBeVisible();
  await page.getByRole('button', { name: 'Delete note' }).click();
  await expect(page.getByText('Note trashed')).toBeVisible();
  await expect(cardByTitle(page, 'Sheet note')).toHaveCount(0);
});

test('bottom sheets dismiss on outside tap (editor stays open)', async ({ context, page }) => {
  await seedNote(context, { title: 'Tap outside', bodyHtml: '<p>content</p>' });
  await page.reload();
  await cardByTitle(page, 'Tap outside').click();
  const dialog = page.getByRole('dialog', { name: 'Tap outside' });
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Add to note' }).click();
  await expect(page.getByRole('dialog', { name: 'Add to note' })).toBeVisible();

  // Tapping the scrim above the sheet closes only the sheet.
  await page.mouse.click(206, 200);
  await expect(page.getByRole('dialog', { name: 'Add to note' })).toHaveCount(0);
  await expect(dialog).toBeVisible();
});

test('FAB → Drawing opens the canvas; an untouched drawing is discarded', async ({ page }) => {
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByRole('button', { name: 'Drawing', exact: true }).click();
  await expect(page.locator('canvas[aria-label="Drawing"]')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('dialog').getByText('Empty drawing discarded')).toBeAttached();
  // The note it was for is as empty: closing it leaves nothing behind.
  await page.getByRole('dialog').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('[data-note-id]')).toHaveCount(0);
});

for (const width of [390, 320]) {
  test(`the reminder sheet holds its lists and its calendar in ${width}px`, async ({
    context,
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    await seedNote(context, { title: 'Remind me here' });
    await page.reload();
    await cardByTitle(page, 'Remind me here').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remind me' }).click();
    await page.getByRole('menuitem', { name: 'Pick date & time' }).click();

    const box = page.locator('[data-reminder-box]');
    const fits = () => box.evaluate((el) => el.scrollWidth <= el.clientWidth);
    await box.getByRole('button', { name: 'Time options' }).click();
    await expect(box.getByRole('menuitem', { name: 'Custom' })).toBeInViewport({ ratio: 1 });
    await box.getByRole('menuitem', { name: 'All day' }).click();
    await box.getByRole('button', { name: 'Repeat options' }).click();
    await box.getByRole('menuitem', { name: 'Custom' }).click();

    // The widest of its views, and then the calendar at the foot of it.
    await box.getByRole('button', { name: 'Repeat options' }).click();
    await box.getByRole('menuitem', { name: 'Month' }).click();
    expect(await fits()).toBe(true);
    await box.getByRole('button', { name: 'End date options' }).click();
    await expect(box.getByRole('grid')).toBeInViewport({ ratio: 1 });
    expect(await fits()).toBe(true);
    await box.getByRole('gridcell', { name: /^15 / }).click();
    await expect(box.getByText(/Occurs until /)).toBeVisible();
    await box.getByRole('button', { name: 'Done' }).click();
    await box.getByRole('button', { name: 'Save' }).click();
    await expect(box).toHaveCount(0);
    await expect(
      page.getByRole('dialog').getByRole('button', { name: /^Recurring task set for / }),
    ).toBeVisible();
  });
}
