import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { cardByTitle, enableExtras, openNoteCard, signUpFreshUser } from './helpers.js';
import { goOffline, goOnline, installOfflineSwitch, waitForLocalCopy } from './local-data.js';

/**
 * Showing and hiding the checkboxes (MATRIX CONV-05, CONV-06). As in Keep, it
 * happens on the spot, whatever was typed a moment before is in it, the caret
 * goes on from where the words end, and Ctrl+Z takes it back.
 */

const TOGGLE = 'Control+Shift+8';

interface NewNote {
  title: string;
  type?: 'text' | 'list';
  bodyHtml?: string;
  items?: { text: string; checked?: boolean; indent?: number }[];
}

async function seed(context: BrowserContext, note: NewNote): Promise<string> {
  const items = note.items?.map((item) => ({ checked: false, indent: 0, ...item }));
  const res = await context.request.post('/api/notes', { data: { ...note, items } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

/** The note as the server has it: its type, its text and its items, `>` for indented and `*` for ticked. */
async function onServer(context: BrowserContext, id: string): Promise<string> {
  const note = (await (await context.request.get(`/api/notes/${id}`)).json()) as {
    type: string;
    bodyHtml: string;
    items: { text: string; checked: boolean; indent: number }[];
  };
  const items = note.items.map((i) => `${i.indent ? '>' : ''}${i.checked ? '*' : ''}${i.text}`);
  return [note.type, note.bodyHtml, ...items].filter((part) => part !== '').join(' | ');
}

async function openIn(page: Page, title: string) {
  await openNoteCard(page, title);
  const dialog = page.getByRole('dialog');
  return {
    dialog,
    body: dialog.locator('.note-editor .ProseMirror'),
    rows: dialog.locator('.list-item-text'),
    undo: dialog.getByRole('button', { name: 'Undo' }),
    redo: dialog.getByRole('button', { name: 'Redo' }),
  };
}

test.beforeEach(async ({ context }) => {
  await installOfflineSwitch(context);
  await signUpFreshUser(context);
});

test('words typed right before the shortcut are in what the note becomes, both ways', async ({
  context,
  page,
}) => {
  const id = await seed(context, { title: 'Quick', bodyHtml: '<p>one</p>' });
  await page.goto('/');
  const { body, rows, dialog } = await openIn(page, 'Quick');

  await body.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' two');
  await page.keyboard.press(TOGGLE);
  await expect(rows).toHaveText(['one two']);
  await expect(body).toBeHidden();
  await expect(rows.first()).toBeFocused();

  await page.keyboard.type(' three');
  await page.keyboard.press(TOGGLE);
  await expect(body).toHaveText('one two three');
  await expect(rows).toHaveCount(0);
  await expect(body).toBeFocused();
  await expect.poll(() => onServer(context, id)).toBe('text | <p>one two three</p>');

  await page.keyboard.type(' four');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => onServer(context, id)).toBe('text | <p>one two three four</p>');
});

test('Ctrl+Z takes a conversion back between the steps around it, and Ctrl+Y does it again', async ({
  context,
  page,
}) => {
  const id = await seed(context, { title: 'Back and forth', bodyHtml: '<p>one</p>' });
  await page.goto('/');
  const { body, rows, undo, redo } = await openIn(page, 'Back and forth');

  await body.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' two');
  await page.keyboard.press(TOGGLE);
  await expect(rows.first()).toBeFocused();
  await page.keyboard.type(' three');
  await expect(rows).toHaveText(['one two three']);

  await page.keyboard.press('Control+z');
  await expect(rows).toHaveText(['one two']);
  await page.keyboard.press('Control+z');
  await expect(rows).toHaveCount(0);
  await expect(body).toHaveText('one two');
  await expect(body).toBeFocused();
  await expect.poll(() => onServer(context, id)).toBe('text | <p>one two</p>');
  // The text came back with its own undo behind it.
  await page.keyboard.press('Control+z');
  await expect(body).toHaveText('one');
  await expect(undo).toBeDisabled();

  for (const _ of [1, 2, 3]) await page.keyboard.press('Control+y');
  await expect(rows).toHaveText(['one two three']);
  await expect(redo).toBeDisabled();
  await expect.poll(() => onServer(context, id)).toBe('list | one two three');

  // Typing after an undo leaves nothing to do again: the list's words are not
  // brought back over the new ones.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(body).toBeFocused();
  await page.keyboard.type('!');
  await expect(redo).toBeDisabled();
  await page.keyboard.press('Control+y');
  await expect(body).toHaveText('one two!');
});

test('a list comes back from its text with its ticks and sub-items', async ({ context, page }) => {
  const id = await seed(context, {
    title: 'Ticked',
    type: 'list',
    items: [{ text: 'bread' }, { text: 'rye', indent: 1 }, { text: 'milk', checked: true }],
  });
  await page.goto('/');
  const { dialog, body, rows, undo } = await openIn(page, 'Ticked');

  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Hide checkboxes' }).click();
  await page.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(body.locator('p')).toHaveText(['bread', 'rye', 'milk']);
  await expect.poll(() => onServer(context, id)).toBe('text | <p>bread</p><p>rye</p><p>milk</p>');

  await undo.click();
  await expect(rows).toHaveText(['bread', 'rye', 'milk']);
  await expect.poll(() => onServer(context, id)).toBe('list | bread | >rye | *milk');
});

test('a line too long for an item leaves the note as it was, and says why', async ({
  context,
  page,
}) => {
  const id = await seed(context, { title: 'Long', bodyHtml: `<p>${'a'.repeat(1001)}</p>` });
  await page.goto('/');
  const { dialog, body, rows, undo } = await openIn(page, 'Long');
  await body.click();
  await page.keyboard.press(TOGGLE);
  const refusal =
    "We can't show checkboxes due to a character limit. Try shortening the lengths of your lines.";
  await expect(page.locator('[data-snackbars]').getByText(refusal)).toBeVisible();
  await expect(dialog.locator('[aria-live]').getByText(refusal)).toHaveCount(1);
  await expect(rows).toHaveCount(0);
  await expect(undo).toBeDisabled();
  expect(await onServer(context, id)).toContain('text | <p>aaa');
});

test('the draft in the composer converts by the same rules', async ({ context, page }) => {
  await page.goto('/');
  await page.getByLabel('Take a note…').click();
  const composer = page.locator('main');
  const body = composer.getByRole('textbox', { name: 'Take a note…' });
  const rows = composer.locator('.list-item-text');
  await expect(body).toBeFocused();
  await page.keyboard.type('one');
  await page.keyboard.press(TOGGLE);
  await expect(rows.first()).toBeFocused();
  await page.keyboard.type(' two');
  await page.keyboard.press(TOGGLE);
  await expect(body).toBeFocused();
  await page.keyboard.type(' three');
  await expect(body).toHaveText('one two three');

  for (const _ of [1, 2]) await page.keyboard.press('Control+z');
  await expect(rows).toHaveText(['one two']);
  await expect(rows.first()).toBeFocused();
  for (const _ of [1, 2]) await page.keyboard.press('Control+z');
  await expect(body).toHaveText('one');
  await expect(body).toBeFocused();
  await page.keyboard.press('Control+y');
  await expect(rows.first()).toBeFocused();
  for (const _ of [1, 2]) await page.keyboard.press('Control+y');
  await expect(body).toHaveText('one two');
  await expect(body).toBeFocused();
  await page.keyboard.press('Control+y');
  await expect(body).toHaveText('one two three');

  await composer.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('[data-note-id]')).toHaveCount(1);
  const id = await page.locator('[data-note-id]').getAttribute('data-note-id');
  await expect.poll(() => onServer(context, id ?? '')).toBe('text | <p>one two three</p>');
});

test.describe('with the extras on', () => {
  test.beforeEach(({ context }) => enableExtras(context));

  test('offline, a conversion waits with the words around it, through a reload', async ({
    context,
    page,
  }) => {
    const id = await seed(context, { title: 'On the train', bodyHtml: '<p>one</p>' });
    await page.goto('/');
    await expect(cardByTitle(page, 'On the train')).toBeVisible();
    await waitForLocalCopy(page, 'On the train');
    await goOffline(context, page);

    const { body, rows, dialog } = await openIn(page, 'On the train');
    await body.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' two');
    await page.keyboard.press(TOGGLE);
    await expect(rows.first()).toBeFocused();
    await page.keyboard.type(' three');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    await waitForLocalCopy(page, 'one two three');

    await page.reload();
    const again = await openIn(page, 'On the train');
    await expect(again.rows).toHaveText(['one two three']);
    await goOnline(context, page);
    await expect.poll(() => onServer(context, id)).toBe('list | one two three');
    await expect(again.rows).toHaveText(['one two three']);
  });

  test('a note with a bullet list opens with nothing to undo, and is not saved again', async ({
    context,
    page,
  }) => {
    await seed(context, { title: 'Bullets', bodyHtml: '<ul><li>one</li><li>two</li></ul>' });
    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'PATCH' && r.url().includes('/api/notes/')) writes.push(r.url());
    });
    await page.goto('/');
    const { dialog, body, undo } = await openIn(page, 'Bullets');
    await expect(body.locator('li')).toHaveText(['one', 'two']);
    await body.click();
    await expect(undo).toBeDisabled();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([]);
  });
});
