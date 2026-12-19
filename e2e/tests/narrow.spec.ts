import { randomUUID } from 'node:crypto';
import type { BrowserContext } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { cardByTitle, signUpFreshUser } from './helpers.js';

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
