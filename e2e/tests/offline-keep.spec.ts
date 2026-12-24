import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';
import { goOffline, goOnline, installOfflineSwitch, offlineSnackbar } from './local-data.js';

/**
 * Keep's own offline mode, the page as it is with the OpenKeep extras off
 * (MATRIX OFF-01…OFF-12, DECISIONS #79): about three seconds after the
 * connection goes, a snackbar says so and the page turns read-mostly; when it
 * is back everything returns, and nothing typed meanwhile is lost. Writing
 * offline, the extras' own mode, is in local-first.spec.ts, offline-media.spec.ts
 * and offline-pwa.spec.ts.
 */

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

interface SeededNote {
  id: string;
  title: string;
}

const seed = async (context: BrowserContext, data: Record<string, unknown>) => {
  const res = await context.request.post('/api/notes', { data });
  expect(res.ok(), `seeding failed: ${res.status()}`).toBeTruthy();
  return (await res.json()) as SeededNote;
};

const fromServer = async (context: BrowserContext, id: string) =>
  (await (await context.request.get(`/api/notes/${id}`)).json()) as {
    title: string;
    bodyHtml: string;
    pinned: boolean;
    archived: boolean;
    items: { text: string; checked: boolean }[];
  };

/** The connection goes and Keep notices: the page is locked once the snackbar is up. */
const dropAndWait = async (context: BrowserContext, page: Page) => {
  await goOffline(context, page);
  await expect(offlineSnackbar(page)).toBeVisible();
};

const opacity = (value: string) => ['opacity', value] as const;
const composerField = (page: Page) => page.getByRole('textbox', { name: 'Take a note…' });

test.beforeEach(async ({ context, page }) => {
  await installOfflineSwitch(context);
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('OFF-01, OFF-02: the snackbar, some three seconds in, and Refresh gone until the connection is back', async ({
  context,
  page,
}) => {
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await expect(refresh).toBeVisible();

  await goOffline(context, page);
  // Not at once: a blink of the network never locks the page.
  await page.waitForTimeout(1500);
  await expect(offlineSnackbar(page)).toHaveCount(0);
  await expect(refresh).toBeVisible();

  const snackbar = offlineSnackbar(page);
  await expect(snackbar).toHaveText('You’re offline. Some functionality may be unavailable.');
  await expect(snackbar.getByRole('button')).toHaveCount(0);
  // The measured box: 452×50.4, 30px in from the corner, #323232, 3px corners.
  const height = page.viewportSize()?.height ?? 0;
  await expect // polled: it rises into its place
    .poll(async () => {
      const b = await snackbar.boundingBox();
      return (
        b && [b.x, b.width, Math.round(b.height * 10) / 10, Math.round(height - b.y - b.height)]
      );
    })
    .toEqual([30, 452, 50.4, 30]);
  await expect(snackbar).toHaveCSS('background-color', 'rgb(50, 50, 50)');
  await expect(snackbar).toHaveCSS('border-radius', '3px');
  await expect(refresh).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'List view' })).toBeVisible();

  await goOnline(context, page);
  await expect(snackbar).toHaveCount(0);
  await expect(refresh).toBeVisible();
});

test('a blink of the network locks nothing', async ({ context, page }) => {
  await composeNote(page, { title: 'Blink', body: 'steady' });
  await goOffline(context, page);
  await page.waitForTimeout(800);
  await goOnline(context, page);
  await page.waitForTimeout(3500);
  await expect(offlineSnackbar(page)).toHaveCount(0);
  await expect(cardRootByTitle(page, 'Blink').locator('[data-offline-locked]')).toHaveCount(0);
});

test('OFF-03: the closed composer opens for nothing and renames its buttons', async ({
  context,
  page,
}) => {
  await dropAndWait(context, page);
  for (const name of [
    'New list is not available',
    'Drawing is not available',
    'Image uploads are not available',
  ]) {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(button).toHaveCSS(...opacity('0.25'));
    await expect(button).toHaveCSS('cursor', 'not-allowed');
    await button.hover();
    await expect(page.getByTestId('tooltip')).toHaveText(name);
  }
  await expect(page.getByRole('button', { name: 'New list', exact: true })).toHaveCount(0);
  // The hint goes with the typing.
  await expect(page.locator('main').getByText('Take a note…')).toBeHidden();

  const field = page.getByLabel('Take a note…');
  await field.click({ force: true });
  await page.keyboard.type('lost words');
  await expect(page.getByLabel('Title', { exact: true })).toHaveCount(0);
  await expect(field).toHaveValue('');
  await field.blur();
  for (const key of ['c', 'l']) {
    await page.keyboard.press(key);
    await expect(page.getByLabel('Title', { exact: true })).toHaveCount(0);
  }

  await goOnline(context, page);
  await expect(page.getByRole('button', { name: 'New list', exact: true })).toBeVisible();
  await composeNote(page, { title: 'Back again', body: 'after the outage' });
});

test('OFF-04: an open composer waits, read-only, and an empty one closes', async ({
  context,
  page,
}) => {
  await composerField(page).click();
  await expect(page.getByLabel('Title', { exact: true })).toBeVisible();
  await dropAndWait(context, page);
  await expect(page.getByLabel('Title', { exact: true })).toHaveCount(0);
  await goOnline(context, page);
  await expect(offlineSnackbar(page)).toHaveCount(0);

  // With words in it the composer stays, holding them, until the network is back.
  await composerField(page).click();
  const title = page.getByLabel('Title', { exact: true });
  await title.pressSequentially('Half a note');
  await composerField(page).fill('typed before');
  await goOffline(context, page);
  // Keep still takes what is typed in the seconds before it notices.
  await composerField(page).press('End');
  await page.keyboard.type(' and during');
  await expect(offlineSnackbar(page)).toBeVisible();

  await expect(title).toHaveJSProperty('readOnly', true);
  await expect(composerField(page)).toHaveAttribute('contenteditable', 'false');
  const composer = page.locator('main');
  for (const name of [
    'Pin',
    'Background options',
    'Remind me',
    'Collaborator',
    'Image uploads are not available',
    'Archive',
    'More',
  ]) {
    const button = composer.getByRole('button', { name, exact: true }).first();
    await expect(button, name).toHaveAttribute('aria-disabled', 'true');
    await expect(button, name).toHaveCSS(...opacity('0.25'));
  }
  for (const name of ['Close', 'Formatting options', 'Undo', 'Redo']) {
    await expect(composer.getByRole('button', { name, exact: true }), name).toHaveCount(0);
  }
  // Neither a click elsewhere nor Escape closes it.
  await page.mouse.click(1100, 700);
  await title.focus();
  await page.keyboard.press('Escape');
  await expect(title).toHaveValue('Half a note');

  await goOnline(context, page);
  await expect(composerField(page)).toHaveAttribute('contenteditable', 'true');
  await composer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(cardRootByTitle(page, 'Half a note')).toContainText('typed before and during');
});

test('OFF-05, OFF-06: every control of a card is dimmed and inert, and a click still opens it', async ({
  context,
  page,
}) => {
  const text = await seed(context, { title: 'Plain card', bodyHtml: '<p>words</p>' });
  const list = await seed(context, {
    title: 'List card',
    type: 'list',
    items: [{ text: 'one' }, { text: 'two' }],
  });
  await page.reload();
  await expect(cardByTitle(page, 'List card')).toBeVisible();
  await dropAndWait(context, page);

  const card = cardRootByTitle(page, 'Plain card');
  const mark = card.getByRole('button', { name: 'Select note' });
  // At rest every card shows its mark at a quarter; the pointer firms it up.
  await expect(mark).toHaveCSS(...opacity('0.25'));
  await card.hover();
  await expect(mark).toHaveCSS(...opacity('1'));
  // `force`: Playwright waits for a control to be enabled before a click.
  await mark.click({ force: true });
  await expect(page.getByText('1 selected')).toHaveCount(0);
  for (const name of [
    'Pin',
    'Background options',
    'Remind me',
    'Collaborator',
    'Image uploads are not available',
    'Archive',
    'More',
  ]) {
    const button = card.getByRole('button', { name, exact: true });
    await expect(button, name).toHaveAttribute('aria-disabled', 'true');
    await expect(button, name).toHaveCSS(...opacity('0.25'));
    await button.click({ force: true });
  }
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const box = cardRootByTitle(page, 'List card').getByRole('checkbox').first();
  await expect(box).toHaveCSS(...opacity('0.15'));
  await box.click({ force: true });
  await expect(box).not.toBeChecked();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await openNoteCard(page, 'Plain card');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await goOnline(context, page);
  await expect(card.locator('[data-offline-locked]')).toHaveCount(0);
  const [plain, items] = await Promise.all([
    fromServer(context, text.id),
    fromServer(context, list.id),
  ]);
  expect({ pinned: plain.pinned, archived: plain.archived }).toEqual({
    pinned: false,
    archived: false,
  });
  expect(items.items.map((i) => i.checked)).toEqual([false, false]);
});

test('OFF-07: no card can be dragged offline', async ({ context, page }) => {
  await composeNote(page, { title: 'Drag B', body: 'b' });
  await composeNote(page, { title: 'Drag A', body: 'a' });
  const order = () =>
    page.locator('[data-note-id]').evaluateAll((els) => els.map((el) => el.textContent));
  const before = await order();
  await dropAndWait(context, page);
  await cardRootByTitle(page, 'Drag A').dragTo(cardRootByTitle(page, 'Drag B'), {
    sourcePosition: { x: 60, y: 14 },
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await order()).toEqual(before);
});

test('OFF-08: an open note turns read-only, keeps what was typed and comes back', async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Open note', body: 'first' });
  await openNoteCard(page, 'Open note');
  const dialog = page.getByRole('dialog');
  const body = dialog.locator('.tiptap');
  await expect(body).toBeFocused();
  await goOffline(context, page);
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' then more');
  await expect(offlineSnackbar(page)).toBeVisible();

  await expect(body).toHaveAttribute('contenteditable', 'false');
  await expect(dialog.getByLabel('Title', { exact: true })).toHaveJSProperty('readOnly', true);
  for (const name of [
    'Pin',
    'Background options',
    'Remind me',
    'Collaborator',
    'Image uploads are not available',
    'Archive',
    'More',
  ]) {
    const button = dialog.getByRole('button', { name, exact: true });
    await expect(button, name).toHaveAttribute('aria-disabled', 'true');
    await expect(button, name).toHaveCSS(...opacity('0.25'));
  }
  for (const name of ['Formatting options', 'Undo', 'Redo']) {
    await expect(dialog.getByRole('button', { name, exact: true }), name).toHaveCount(0);
  }
  await expect(dialog.getByText(/^Edited/)).toBeVisible();
  // Ctrl+Z takes back nothing.
  await page.keyboard.press('Control+z');
  await expect(body).toHaveText('first then more');

  await goOnline(context, page);
  await expect(body).toHaveAttribute('contenteditable', 'true');
  await expect(dialog.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(cardRootByTitle(page, 'Open note')).toContainText('first then more');
});

test('OFF-08: an open list keeps what was typed into it as the connection went, every time', async ({
  context,
  page,
}) => {
  const list = await seed(context, {
    title: 'Open list',
    type: 'list',
    items: [{ text: 'one' }, { text: 'two' }],
  });
  await page.reload();
  await openNoteCard(page, 'Open list');
  const dialog = page.getByRole('dialog');
  const items = dialog.getByRole('textbox', { name: 'List item' });
  await expect(items).toHaveCount(2);

  // Twice in one visit: the second outage is no worse than the first.
  for (const round of ['a', 'b']) {
    await items.nth(1).click();
    await page.keyboard.press('End');
    await goOffline(context, page);
    await page.keyboard.type(round);
    await expect(offlineSnackbar(page)).toBeVisible();
    await expect(page.getByText('Changes could not be saved.')).toHaveCount(0);
    await expect(items.nth(1)).toHaveAttribute('contenteditable', 'false');
    await expect(dialog.getByRole('checkbox').first()).toHaveCSS(...opacity('0.15'));
    await expect(dialog.getByRole('button', { name: 'Add list item', exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await goOnline(context, page);
    await expect(items.nth(1)).toHaveAttribute('contenteditable', 'true');
    await expect
      .poll(async () => (await fromServer(context, list.id)).items.map((i) => i.text))
      .toEqual(['one', round === 'a' ? 'twoa' : 'twoab']);
  }
});

test('OFF-08: chips, pictures and the viewer lose their controls, not their content', async ({
  context,
  page,
}) => {
  const label = (await (
    await context.request.post('/api/labels', { data: { name: 'Trips' } })
  ).json()) as { id: string };
  const note = await seed(context, { title: 'With chips', bodyHtml: '<p>x</p>' });
  expect((await context.request.put(`/api/notes/${note.id}/labels/${label.id}`)).ok()).toBeTruthy();
  const at = new Date(Date.now() + 86_400_000).toISOString();
  expect(
    (
      await context.request.put(`/api/notes/${note.id}/reminder`, {
        data: { remindAt: at, timezone: 'America/Fortaleza' },
      })
    ).ok(),
  ).toBeTruthy();
  expect(
    (
      await context.request.post(`/api/notes/${note.id}/attachments`, {
        multipart: { file: { name: 'dot.png', mimeType: 'image/png', buffer: PNG } },
      })
    ).ok(),
  ).toBeTruthy();
  await page.reload();
  await expect(cardRootByTitle(page, 'With chips').getByText('Trips')).toBeVisible();
  await dropAndWait(context, page);

  const card = cardRootByTitle(page, 'With chips');
  const reminder = card.locator('[data-reminder-chip] button').first();
  await expect(reminder).toHaveAttribute('aria-disabled', 'true');
  await expect(reminder).toHaveCSS('cursor', 'not-allowed');
  await reminder.click({ force: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Remove label Trips' })).toHaveCount(0);

  await openNoteCard(page, 'With chips');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Trips')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
  await expect(dialog.locator('img').first()).toBeVisible();
});

test('OFF-09: `j` then `x` still selects, and the bar stays as it is online', async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Pick me', body: 'x' });
  await dropAndWait(context, page);
  await page.getByLabel('Take a note…').blur();
  await page.keyboard.press('j');
  await page.keyboard.press('x');
  await expect(page.getByText('1 selected')).toBeVisible();
  // The bar comes last on the page, after the card's own (locked) controls.
  for (const name of ['Pin', 'Background options', 'Remind me', 'Archive', 'More']) {
    const action = page.getByRole('button', { name, exact: true }).last();
    await expect(action, name).toBeEnabled();
    await expect(action, name).not.toHaveAttribute('data-offline-locked');
  }
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await expect(page.getByText('1 selected')).toHaveCount(0);
});

test('OFF-10, OFF-11: search, the drawer and Settings keep working from the local copy', async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Apples', body: 'green' });
  await composeNote(page, { title: 'Bananas', body: 'ripe' });
  await dropAndWait(context, page);
  await page.getByRole('textbox', { name: 'Search' }).fill('ripe');
  await expect(cardByTitle(page, 'Bananas')).toBeVisible();
  await expect(cardByTitle(page, 'Apples')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear search' }).click();

  await page.getByRole('link', { name: 'Archive' }).click();
  await expect(page.getByText('Your archived notes appear here')).toBeVisible();
  await page.getByRole('link', { name: 'Trash' }).click();
  await expect(page.getByText('No notes in Trash')).toBeVisible();
  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  // The snackbar stays over the dialog and its scrim.
  const snack = await offlineSnackbar(page).boundingBox();
  const [x, y] = [(snack?.x ?? 0) + 200, (snack?.y ?? 0) + 25];
  expect(
    await page.evaluate<string | null>(
      `document.elementFromPoint(${x}, ${y})?.closest('output')?.dataset.testid ?? null`,
    ),
  ).toBe('offline-snackbar');
});

test('OFF-12: with the extras on, the same outage locks nothing', async ({ context, page }) => {
  await enableExtras(context);
  await page.reload();
  await composeNote(page, { title: 'Free', body: 'text' });
  await dropAndWait(context, page);
  await expect(page.locator('[data-offline-locked]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'New list', exact: true })).toBeVisible();
  await composeNote(page, { title: 'Written offline', body: 'still works' });
  await openNoteCard(page, 'Written offline');
  await expect(page.getByLabel('Title', { exact: true })).toHaveJSProperty('readOnly', false);
});
