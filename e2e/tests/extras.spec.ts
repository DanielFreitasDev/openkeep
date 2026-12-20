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

/**
 * The EXTRA-01/02 sweep: every screen, menu and extras-only shortcut, once with
 * the extras off (none of OpenKeep's own controls may show) and once with them
 * on (each must be reachable). The lists are FEATURES.md's "OpenKeep extra"
 * entries and MATRIX EXT-01..11.
 */
async function seedSweep(context: import('@playwright/test').BrowserContext) {
  const post = async (data: Record<string, unknown>) => {
    const res = await context.request.post('/api/notes', { data });
    expect(res.ok(), `seed failed: ${res.status()}`).toBeTruthy();
    return (await res.json()) as { id: string };
  };
  await post({ type: 'text', title: 'Sweep text', bodyHtml: '<p>alpha beta gamma</p>' });
  await post({
    type: 'list',
    title: 'Sweep list',
    items: [
      { text: 'one', checked: false },
      { text: 'two', checked: true },
    ],
  });
  const reminded = await post({ type: 'text', title: 'Sweep reminder', bodyHtml: '<p>r</p>' });
  const at = new Date(Date.now() + 2 * 86_400_000).toISOString();
  expect(
    (
      await context.request.put(`/api/notes/${reminded.id}/reminder`, {
        data: { remindAt: at, timezone: 'America/Fortaleza' },
      })
    ).ok(),
  ).toBeTruthy();
  expect(
    (await context.request.post('/api/labels', { data: { name: 'Sweep' } })).ok(),
  ).toBeTruthy();
}

/** OpenKeep-only controls, by where they live and what they are called. */
const EDITOR_EXTRAS = ['Attach file', 'Record audio'];
const EDITOR_MENU_EXTRAS = [
  'Find in note',
  'Save as template',
  'Protect note',
  'Download as .md',
  'Print',
  // On a text note; a list offers "Add text" instead (checked in the composer).
  'Add checkboxes',
];
const CARD_MENU_EXTRAS = ['Save as template', 'Protect note', 'Download as .md', 'Print'];
const FORMAT_EXTRAS = ['Heading 3', 'Strikethrough', 'Bulleted list'];
const SETTINGS_EXTRAS = [
  'Reminder defaults',
  'Calendar feed',
  'Storage',
  'AI features',
  // "Error reports" also needs the instance's ERROR_REPORTING_DSN, which the
  // e2e stack does not set: error-reporting.spec.ts covers it.
];

async function sweep(page: Page, extras: boolean) {
  const present = async (locator: import('@playwright/test').Locator, what: string) => {
    if (extras) await expect(locator.first(), `${what} (extras on)`).toBeVisible();
    else await expect(locator, `${what} (extras off)`).toHaveCount(0);
  };

  // Board: the sort menu.
  await page.goto('/');
  await expect(cardByTitle(page, 'Sweep text')).toBeVisible();
  await present(page.getByRole('button', { name: 'Sort notes' }), 'sort');

  // Card More menu.
  const card = cardRootByTitle(page, 'Sweep text');
  await card.hover();
  await card.getByRole('button', { name: 'More', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Delete note' })).toBeVisible();
  for (const name of CARD_MENU_EXTRAS) {
    await present(page.getByRole('menuitem', { name, exact: true }), `card menu: ${name}`);
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  // The editor: its bar, its More menu, the format bar, the counts, Ctrl+F.
  await openNoteCard(page, 'Sweep text');
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.note-editor')).toBeVisible();
  for (const name of EDITOR_EXTRAS) {
    await present(dialog.getByRole('button', { name, exact: true }), `editor: ${name}`);
  }
  await present(dialog.getByText(/^\d+ words? · \d+ characters?$/), 'word count');
  await dialog.locator('.tiptap').click();
  await page.keyboard.press('Control+f');
  await present(dialog.getByRole('textbox', { name: 'Find in note' }), 'Ctrl+F find bar');
  if (extras) await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Formatting options' }).first().click();
  await expect(dialog.getByRole('button', { name: 'Bold' })).toBeVisible();
  for (const name of FORMAT_EXTRAS) {
    await present(dialog.getByRole('button', { name, exact: true }), `format bar: ${name}`);
  }
  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  for (const name of EDITOR_MENU_EXTRAS) {
    await present(menu.getByRole('menuitem', { name, exact: true }), `editor menu: ${name}`);
  }
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The composer: templates and AI never show with extras off; its More menu
  // has no "Add text" on a list.
  await page.getByRole('button', { name: 'New list' }).click();
  // The composer comes before the cards, so its More is the first in the page.
  const composerMore = page
    .locator('main')
    .getByRole('button', { name: 'More', exact: true })
    .first();
  await composerMore.click();
  const composerMenu = page.getByRole('menu');
  await expect(composerMenu).toBeVisible();
  await present(
    composerMenu.getByRole('menuitem', { name: 'Add text', exact: true }),
    'composer: Add text',
  );
  await page.keyboard.press('Escape');
  await expect(composerMenu).toHaveCount(0);
  const closeComposer = page.locator('main').getByRole('button', { name: 'Close' });
  if (await closeComposer.isVisible()) await closeComposer.click();

  // Reminders: the calendar view switch.
  await page.getByRole('link', { name: 'Reminders' }).click();
  await expect(cardByTitle(page, 'Sweep reminder')).toBeVisible();
  await present(page.getByRole('group', { name: 'Reminders view' }), 'calendar switch');

  // Search: the operators card, and Save search once something is typed.
  await page.getByRole('textbox', { name: 'Search' }).click();
  await present(page.getByRole('region', { name: 'Search operators' }), 'search operators');
  await page.getByRole('textbox', { name: 'Search' }).fill('alpha');
  await expect(cardByTitle(page, 'Sweep text')).toBeVisible();
  await present(page.getByRole('button', { name: 'Save search' }), 'save search');

  // Edit labels: the tree's handles and the colour/emoji picker.
  await page.goto('/');
  await page.getByRole('button', { name: 'Edit Labels' }).click();
  const labels = page.getByRole('dialog');
  await expect(labels.getByRole('textbox', { name: 'Enter label name' }).first()).toBeVisible();
  await present(labels.getByRole('button', { name: 'Reorder Sweep' }), 'label reorder');
  await present(labels.getByRole('button', { name: 'Colour and emoji for Sweep' }), 'label style');
  await page.keyboard.press('Escape');

  // Settings: OpenKeep's sections.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings).toBeVisible();
  for (const name of SETTINGS_EXTRAS) {
    await present(settings.getByText(name, { exact: true }), `settings: ${name}`);
  }
  // The system/light/dark picker; Keep has the dark-theme checkbox alone.
  await present(settings.getByRole('combobox', { name: 'Theme' }), 'settings: theme picker');
  await page.keyboard.press('Escape');

  // The shortcuts dialog: OpenKeep's own rows sit in a section of their own.
  await page.getByRole('button', { name: 'Refresh' }).focus();
  await page.keyboard.press('Shift+Slash');
  const shortcuts = page.getByRole('dialog');
  await expect(shortcuts.getByText('Keyboard shortcuts')).toBeVisible();
  await present(shortcuts.getByText('OpenKeep extras', { exact: true }), 'shortcut extras section');
  await page.keyboard.press('Escape');
}

test('EXTRA-01 sweep: with the extras off no OpenKeep-only control shows anywhere', async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  await signUpFreshUser(context);
  await seedSweep(context);
  await sweep(page, false);
});

test('EXTRA-01 sweep: with the extras on every one of them is reachable', async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  await signUpFreshUser(context);
  const on = await context.request.patch('/api/settings', { data: { openkeepExtras: true } });
  expect(on.ok()).toBeTruthy();
  await seedSweep(context);
  await sweep(page, true);
});
