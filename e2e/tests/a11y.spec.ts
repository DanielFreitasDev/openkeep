import { expect, test } from '@playwright/test';
import { expectNoSeriousViolations } from './axe.js';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';
import { solidPng } from './png.js';

test('axe: grid, editor, search, settings and trash pass in light and dark', async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  await signUpFreshUser(context);
  await page.goto('/');
  await composeNote(page, { title: 'A11y note', body: 'accessible body text' });
  // Something for each of the search screen's cards to offer: a list for
  // Types and a colour for Colors (Keep shows only what the notes carry).
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByRole('textbox', { name: 'List item' }).last().fill('accessible item');
  await page.keyboard.press('Escape');
  await cardRootByTitle(page, 'A11y note').hover();
  await cardRootByTitle(page, 'A11y note')
    .getByRole('button', { name: 'Background options' })
    .click();
  await page.getByRole('radio', { name: 'Coral' }).click();
  await page.keyboard.press('Escape');

  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
    }

    await expect(cardByTitle(page, 'A11y note')).toBeVisible();
    await expectNoSeriousViolations(page, `grid ${theme}`);

    await cardByTitle(page, 'A11y note').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoSeriousViolations(page, `editor ${theme}`);
    await page.keyboard.press('Escape');

    await page.getByRole('textbox', { name: 'Search' }).click();
    await expect(page.getByRole('heading', { name: 'Types' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Colors' })).toBeVisible();
    await expectNoSeriousViolations(page, `search ${theme}`);
    await page.getByRole('button', { name: 'Clear search' }).click();

    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('menuitem', { name: 'Settings' }).click();
    await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
    await expectNoSeriousViolations(page, `settings ${theme}`);
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('link', { name: 'Trash' }).click();
    await expect(page.getByText(/Notes in Trash are deleted/)).toBeVisible();
    await expectNoSeriousViolations(page, `trash ${theme}`);
    await page.getByRole('link', { name: 'Notes', exact: true }).click();
  }
});

test('axe: the search screen’s Things card passes expanded, in light and dark', async ({
  context,
  page,
}) => {
  test.setTimeout(90_000);
  await signUpFreshUser(context);
  await page.goto('/');
  for (const note of [
    { title: 'Pizza night', body: 'recipe: flour and cheese' },
    { title: 'Movie night', body: 'the new film at the cinema' },
    { title: 'Concert playlist', body: 'guitar songs' },
    { title: 'Museum visit', body: 'the museum and the beach' },
    { title: 'Trip plan', body: 'flight and hotel' },
  ]) {
    await composeNote(page, note);
  }

  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
    }
    await page.getByRole('textbox', { name: 'Search' }).click();
    const things = page.getByRole('region', { name: 'Things' });
    await expect(things.getByRole('button', { name: 'More' })).toBeVisible();
    await expectNoSeriousViolations(page, `things collapsed ${theme}`);
    await things.getByRole('button', { name: 'More' }).click();
    await expect(things.getByRole('button', { name: 'Less' })).toBeVisible();
    await expectNoSeriousViolations(page, `things expanded ${theme}`);
    await page.getByRole('button', { name: 'Clear search' }).click();
  }
});

test('axe: the Email to note dialog passes in light and dark', async ({ context, page }) => {
  await signUpFreshUser(context);
  await enableExtras(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();

  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
    }
    await page.getByRole('button', { name: 'OpenKeep account' }).click();
    await page.getByRole('menuitem', { name: 'Email to note' }).click();
    const dialog = page.getByRole('dialog', { name: 'Email to note' });
    if (theme === 'light') await dialog.getByRole('button', { name: 'Create address' }).click();
    await expect(dialog.getByLabel('Note address')).toBeVisible();
    await expect(dialog.getByTestId('email-sender')).toHaveCount(1);
    await expectNoSeriousViolations(page, `email to note ${theme}`);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toHaveCount(0);
  }
});

test('the collapsed rail keeps a name on every row', async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect.poll(async () => (await nav.boundingBox())?.width).toBe(80);
  // Discs with no text would be links and buttons with no name at all.
  await expect(nav.getByRole('link', { name: 'Reminders' })).toBeAttached();
  await expect(nav.getByRole('link', { name: 'Trash' })).toBeAttached();
  await expect(nav.getByRole('button', { name: 'Edit labels' })).toBeAttached();
});

test("axe: Keep's one-time tips pass", async ({ context, page }) => {
  await signUpFreshUser(context, 'A11y tips', { tips: true });
  await page.goto('/');
  await composeNote(page, { title: 'Tips note', body: 'text' });
  await expect(page.getByRole('region', { name: 'Dark theme is here' })).toBeVisible();
  await expectNoSeriousViolations(page, 'dark-theme card');

  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Tips list');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('item');
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('second item');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
  await cardByTitle(page, 'Tips list').click();
  await expect(
    page
      .getByRole('dialog')
      .getByText('To indent, drag the items on your list or use the shortcut CTRL + ].'),
  ).toBeVisible();
  await expectNoSeriousViolations(page, 'list tip');
});

test('axe: the Security dialog and the login page pass in light and dark', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context, 'A11y security');
  await page.goto('/');
  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
    }
    await page.getByRole('button', { name: 'OpenKeep account' }).click();
    await page.getByRole('menuitem', { name: 'Security' }).click();
    const dialog = page.getByRole('dialog', { name: 'Security' });
    await dialog.getByRole('button', { name: 'Turn on' }).click();
    await expect(dialog.getByLabel('Enter your password to continue')).toBeVisible();
    await expectNoSeriousViolations(page, `security ${theme}`);
    await dialog.getByRole('button', { name: 'Done' }).click();
  }

  // The theme follows the account, so the login page is checked signed out
  // in the default (light) theme, with the SSO and passkey buttons showing.
  await context.clearCookies();
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expectNoSeriousViolations(page, 'login');
});

test('axe: list cards on every note color and background keep their contrast, in light and dark', async ({
  context,
  page,
}) => {
  test.setTimeout(150_000);
  await signUpFreshUser(context);
  const colors = [
    'default',
    'coral',
    'peach',
    'sand',
    'mint',
    'sage',
    'fog',
    'storm',
    'dusk',
    'blossom',
    'clay',
    'chalk',
  ];
  const backgrounds = ['groceries', 'food', 'music', 'recipes', 'notes', 'places'];
  for (const [i, color] of colors.entries()) {
    // A struck-through completed item, an open one, and a search match on the
    // struck one: the pairs the audit found under 4.5:1.
    const res = await context.request.post('/api/notes', {
      data: {
        type: 'list',
        title: `List ${color}`,
        color,
        background: i % 2 === 1 ? backgrounds[(i - 1) / 2] : 'none',
        items: [
          { text: 'open item', checked: false },
          { text: 'struck zebra item', checked: true },
        ],
      },
    });
    expect(res.ok()).toBe(true);
  }
  await page.goto('/');

  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
    }
    await expect(cardByTitle(page, 'List chalk')).toBeVisible();
    await expect(
      cardRootByTitle(page, 'List fog').getByRole('checkbox', { name: 'struck zebra item' }),
    ).toHaveAttribute('aria-checked', 'true');
    await expectNoSeriousViolations(page, `colored lists ${theme}`);

    // The editor fades its completed rows the same way.
    for (const color of ['fog', 'peach']) {
      // On the title: a list card's middle can be its completed toggle.
      await openNoteCard(page, `List ${color}`);
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoSeriousViolations(page, `colored list editor (${color}) ${theme}`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }

    // A search match on a struck-through item, on every color.
    await page.getByRole('textbox', { name: 'Search' }).fill('zebra');
    await expect(page.locator('mark.search-match')).toHaveCount(colors.length);
    await expectNoSeriousViolations(page, `search highlights on colored lists ${theme}`);
    await page.getByRole('button', { name: 'Clear search' }).click();
  }
});

test('axe: the drawing editor (tip, palette, menus) and the picture viewer pass in light and dark', async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  // Keep the long-notes tip so the snackbar is on screen for the scan.
  await signUpFreshUser(context, 'E2E User', { tips: true });
  await context.request.patch('/api/settings', {
    data: { dismissedTips: ['dark-theme-promo', 'list-indent', 'undo-redo'] },
  });
  await page.goto('/');
  await composeNote(page, { title: 'Axe sketch', body: 'ink and a picture' });
  await openNoteCard(page, 'Axe sketch');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Add drawing' }).click();
  const canvas = page.locator('canvas[aria-label="Drawing"]');
  await expect(canvas).toBeVisible();
  const area = await canvas.boundingBox();
  if (!area) throw new Error('canvas not laid out');
  await page.mouse.move(area.x + 200, area.y + 200);
  await page.mouse.down();
  await page.mouse.move(area.x + 400, area.y + 260, { steps: 10 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Add image' }).click();
  await (await chooser).setFiles({
    name: 'p.png',
    mimeType: 'image/png',
    buffer: solidPng(300, 200, [70, 130, 180]),
  });
  await expect(dialog.locator('img[src*="/api/attachments/"]')).toHaveCount(2);
  await page.keyboard.press('Escape');

  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
    }
    await openNoteCard(page, 'Axe sketch');
    await expect(dialog).toBeVisible();

    // The drawing editor: bar, tip, then each panel open in turn.
    await dialog.getByRole('button', { name: 'Edit drawing' }).click();
    await expect(canvas).toBeVisible();
    await expect(page.getByText('Taking long notes?')).toBeVisible();
    await expectNoSeriousViolations(page, `drawing editor ${theme}`);
    await page
      .getByRole('button', { name: 'Open Marker Tool Color and Size Selector', exact: true })
      .click();
    await expect(page.getByRole('button', { name: 'Size 1', exact: true })).toBeVisible();
    await expectNoSeriousViolations(page, `drawing colours ${theme}`);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Open grid options' }).first().click();
    await expect(page.getByRole('menuitemradio')).toHaveCount(4);
    await expectNoSeriousViolations(page, `drawing grid ${theme}`);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'More Options', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'New drawing' })).toBeVisible();
    await expectNoSeriousViolations(page, `drawing more ${theme}`);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Fullscreen Mode' }).click();
    await expectNoSeriousViolations(page, `drawing card ${theme}`);
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    // The viewer, on the photo.
    await dialog.getByRole('button', { name: 'Open image' }).click();
    await expect(page.getByRole('dialog', { name: 'Showing viewer.' })).toBeVisible();
    await expectNoSeriousViolations(page, `viewer ${theme}`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
});

test("A11Y-05: Keep's screen-reader map — landmarks, skip link, checkbox announcements, Ctrl+Enter and Escape", async ({
  context,
  page,
}) => {
  test.setTimeout(90_000);
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();

  // Banner, then navigation, then main — in that order in the page.
  const order = (await page.evaluate(`[...document.querySelectorAll('header, nav, main')]
    .filter((el) => getComputedStyle(el).display !== 'none')
    .map((el) => el.tagName.toLowerCase())`)) as string[];
  expect(order.indexOf('header')).toBeLessThan(order.indexOf('nav'));
  expect(order.indexOf('nav')).toBeLessThan(order.indexOf('main'));
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await expect(page.getByRole('main')).toBeVisible();

  // The banner reads "Main menu", then the skip link, which moves the focus to main.
  const banner = page.getByRole('banner');
  await banner.getByRole('button', { name: 'Main menu' }).focus();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  // Ctrl+Enter keeps a note; Escape also closes and keeps (Keep: "Escape cancels").
  await page.getByLabel('Take a note…').click();
  const titleField = page.getByLabel('Title', { exact: true });
  await titleField.click();
  await titleField.pressSequentially('Saved with Ctrl Enter');
  await expect(titleField).toHaveValue('Saved with Ctrl Enter');
  await page.keyboard.press('Control+Enter');
  await expect(cardByTitle(page, 'Saved with Ctrl Enter')).toBeVisible();

  await openNoteCard(page, 'Saved with Ctrl Enter');
  const dialog = page.getByRole('dialog');
  // "Checkboxes shown" / "Checkboxes hidden", spoken from the note's own live region.
  await page.keyboard.press('Control+Shift+8');
  await expect(dialog.getByText('Checkboxes shown')).toBeAttached();
  await page.keyboard.press('Control+Shift+8');
  await expect(dialog.getByText('Checkboxes hidden')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await expectNoSeriousViolations(page, 'board with landmarks');
});

test('A11Y-05: two quick Ctrl+Shift+8 presses end where they started, each flip said once', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  const res = await context.request.post('/api/notes', {
    data: { type: 'text', title: 'Quick toggles', bodyHtml: '<p>milk</p>' },
  });
  const note = (await res.json()) as { id: string };
  // The server takes its time: the second press lands before the first answer.
  await page.route('**/api/notes/*/convert', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.continue();
  });
  let answered = 0;
  page.on('response', (r) => {
    if (new URL(r.url()).pathname.endsWith('/convert')) answered += 1;
  });
  await page.goto(`/?note=${note.id}`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.tiptap')).toBeFocused();
  await page.keyboard.press('Control+Shift+8');
  await page.keyboard.press('Control+Shift+8');

  // Shown, then hidden: Keep says each flip, and what became of the note, once.
  const live = dialog.locator('[aria-live="polite"].sr-only p');
  await expect(live).toHaveText([
    'Checkboxes shown',
    'Text note converted to list note',
    'Checkboxes hidden',
    'List note converted to text note',
  ]);
  await expect(dialog.locator('.tiptap')).toHaveText('milk');
  await expect(dialog.getByRole('button', { name: 'Add list item' })).toHaveCount(0);
  await expect.poll(() => answered).toBe(2);
  const saved = await (await context.request.get(`/api/notes/${note.id}`)).json();
  expect(saved.type).toBe('text');
});
