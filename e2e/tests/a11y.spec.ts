import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';

/**
 * Axe reads computed colors, so a surface caught mid-fade reports a blended
 * foreground and trips the contrast rule — the way this shows up in a report is
 * unmistakable: the failing nodes carry greys that are in no palette, the muted
 * token part of the way to the paper behind it.
 *
 * Asking once whether `getAnimations()` is quiet is not enough, which is what
 * used to make this spec flaky under load: these screens animate on mount (the
 * search panel's sections stagger in over ~440ms, the editor morphs out of the
 * card), and a check that runs before the animation has been registered sees an
 * empty list and passes *before* the fade begins — the report then names greys
 * that are in no palette. So quiet has to hold across several consecutive
 * frames, and anything found in between is waited out; the callers help by
 * asserting something on the new screen first, which is what proves it mounted.
 * Looping animations (the sync spinner) never finish and are excluded; the
 * deadline keeps a restarting one from hanging the test.
 */
async function settleAnimations(page: Page) {
  await page.evaluate(`(async () => {
    const deadline = performance.now() + 3000;
    const running = () =>
      document
        .getAnimations()
        .filter(
          (a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity,
        );
    for (let quietFrames = 0; quietFrames < 6 && performance.now() < deadline; ) {
      const pending = running();
      if (pending.length === 0) {
        quietFrames++;
        await new Promise(requestAnimationFrame);
      } else {
        quietFrames = 0;
        await Promise.all(pending.map((a) => a.finished.catch(() => undefined)));
      }
    }
  })()`);
}

async function expectNoSeriousViolations(page: Page, context: string) {
  await settleAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .exclude('.tiptap') // contenteditable internals are ProseMirror-managed
    .analyze();
  const serious = results.violations.filter(
    (v: { impact?: string | null }) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    serious,
    `${context}: ${serious.map((v: { id: string; nodes: unknown[] }) => `${v.id} (${v.nodes.length})`).join(', ')}`,
  ).toEqual([]);
}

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
