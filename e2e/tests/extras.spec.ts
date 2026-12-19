import { expect, type Page, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';

/**
 * The OpenKeep extras switch (MATRIX EXTRA-01) and what "off" means
 * (EXTRA-02): Keep's menus and flows only. Each OpenKeep feature has its own
 * spec, which turns the extras on; this one walks the surfaces those specs
 * never look at with the extras off.
 */

const extrasItem = (page: Page) => page.getByRole('menuitemcheckbox', { name: 'OpenKeep extras' });

async function openAccountMenu(page: Page) {
  await page.getByRole('button', { name: 'Account' }).first().click();
  await expect(extrasItem(page)).toBeVisible();
}

test('the extras switch is off by default, flips from the account menu and stays per account', async ({
  browser,
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sort notes' })).toHaveCount(0);

  await openAccountMenu(page);
  await expect(extrasItem(page)).toHaveAttribute('aria-checked', 'false');
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/settings') && r.request().method() === 'PATCH',
  );
  await extrasItem(page).click();
  expect((await (await saved).json()).openkeepExtras).toBe(true);
  await expect(extrasItem(page)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  // An extra appears at once, without a reload.
  await expect(page.getByRole('button', { name: 'Sort notes' })).toBeVisible();

  // Persisted on the account, not in this tab.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sort notes' })).toBeVisible();
  await openAccountMenu(page);
  await expect(extrasItem(page)).toHaveAttribute('aria-checked', 'true');

  // Per account: somebody else on the same instance still gets Keep.
  const otherContext = await browser.newContext({ locale: 'en-US' });
  try {
    await signUpFreshUser(otherContext, 'Someone Else');
    const theirs = await otherContext.request.get('/api/settings');
    expect((await theirs.json()).openkeepExtras).toBe(false);
  } finally {
    await otherContext.close();
  }

  // And back off: the extra goes with it.
  await extrasItem(page).click();
  await expect(extrasItem(page)).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Sort notes' })).toHaveCount(0);
});

test("with the extras off the app offers Keep's menus only", async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await composeNote(page, { title: 'Keep one', body: 'milk' });
  await composeNote(page, { title: 'Keep two', body: 'bread' });

  // No sort in the bar.
  await expect(page.getByRole('button', { name: 'Sort notes' })).toHaveCount(0);

  // A search filters (typed operators included), but cannot be saved.
  const box = page.getByRole('textbox', { name: 'Search' });
  await box.click();
  await box.fill('milk');
  await expect(cardByTitle(page, 'Keep one')).toBeVisible();
  await expect(cardByTitle(page, 'Keep two')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save search' })).toHaveCount(0);
  await page.goto('/');
  await expect(cardByTitle(page, 'Keep two')).toBeVisible();

  // The selection menu has no bulk collaborator and no merge.
  for (const title of ['Keep one', 'Keep two']) {
    await cardRootByTitle(page, title).hover();
    await cardRootByTitle(page, title).getByRole('button', { name: 'Select note' }).click();
  }
  await expect(page.getByText('2 selected')).toBeVisible();
  await page
    .getByTestId('selection-bar')
    .getByRole('button', { name: 'More', exact: true })
    .click();
  await expect(page.getByRole('menuitem', { name: 'Delete note' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Merge notes' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Collaborator' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByText('2 selected')).toHaveCount(0);

  // Sharing is Keep's: people only — no permission picker, no public link.
  await cardRootByTitle(page, 'Keep one').hover();
  await cardRootByTitle(page, 'Keep one').getByRole('button', { name: 'Collaborator' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create link' })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Permission', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // The open note has no recorder and no file attachment.
  await openNoteCard(page, 'Keep one');
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.note-editor')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Attach file' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Record audio' })).toHaveCount(0);
  await page.keyboard.press('Escape');
});
