import { AxeBuilder } from '@axe-core/playwright';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { settleAnimations } from './axe.js';
import {
  cardByTitle,
  cardRootByTitle,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';
import { goOffline, goOnline, installOfflineSwitch } from './local-data.js';

/**
 * COMP-02 (formatting inside list items), COMP-03 (Undo right after "New
 * list") and R13 (text and a checklist in one note, an OpenKeep extra).
 * Keep's behaviour: the COMP-02 capture of keep.google.com (SPEC-comp02-2026-12-19.md)
 * (steps 1–10) and keep-list-format/0{1..3}-*.png.
 */

interface SeedItem {
  text: string;
  html?: string;
  checked?: boolean;
  indent?: 0 | 1;
}

interface ServerNote {
  id: string;
  type: 'text' | 'list';
  bodyHtml: string;
  items: { text: string; html: string; checked: boolean; indent: number }[];
}

async function seedNote(
  context: BrowserContext,
  data: { title: string; type?: 'text' | 'list'; bodyHtml?: string; items?: SeedItem[] },
): Promise<ServerNote> {
  const res = await context.request.post('/api/notes', { data: { type: 'list', ...data } });
  expect(res.ok(), `create failed: ${res.status()}`).toBeTruthy();
  return (await res.json()) as ServerNote;
}

async function serverNote(context: BrowserContext, id: string): Promise<ServerNote> {
  const res = await context.request.get(`/api/notes/${id}`);
  return (await res.json()) as ServerNote;
}

/** The note just written in the composer, once the server has it: its card shows before. */
async function composedNote(context: BrowserContext, title: string): Promise<ServerNote> {
  let composed: ServerNote | undefined;
  await expect
    .poll(async () => {
      const notes = (await (await context.request.get('/api/notes')).json()) as (ServerNote & {
        title: string;
      })[];
      composed = notes.find((n) => n.title === title);
      return composed !== undefined;
    }, `the server has "${title}"`)
    .toBe(true);
  return composed!;
}

const dialogOf = (page: Page) => page.getByRole('dialog');
/** The composer (the board's cards have More buttons of their own). */
const composerOf = (page: Page) => page.locator('[data-no-marquee]');
const itemsOf = (page: Page) => dialogOf(page).getByRole('textbox', { name: 'List item' });

/** Selects an item's whole text with the keyboard (Keep: Shift+Home from the end). */
async function selectAll(item: Locator) {
  await item.click();
  await item.press('End');
  await item.press('Shift+Home');
}

/** The caret at `offset` characters into an item. */
async function caretAt(item: Locator, offset: number) {
  await item.click();
  await item.press('Home');
  for (let i = 0; i < offset; i++) await item.press('ArrowRight');
}

async function openFormatBar(page: Page) {
  const bar = page.getByRole('toolbar', { name: 'Formatting options' });
  if (!(await bar.isVisible())) {
    await dialogOf(page).getByRole('button', { name: 'Formatting options' }).click();
  }
  await expect(bar).toBeVisible();
  return bar;
}

async function closeEditor(page: Page) {
  await page.keyboard.press('Escape');
  await expect(dialogOf(page)).toHaveCount(0);
}

test.describe('formatting inside list items (COMP-02)', () => {
  test.beforeEach(async ({ context, page }) => {
    await signUpFreshUser(context);
    await page.goto('/');
    await expect(page.getByLabel('Take a note…')).toBeVisible();
  });

  test('marks on a selection and a block per item, from the shortcuts and the A bar; the card shows them', async ({
    context,
    page,
  }) => {
    const note = await seedNote(context, {
      title: 'Rich probe',
      items: [
        { text: 'alpha b' },
        { text: 'delta italic' },
        { text: 'epsilon underline' },
        { text: 'zeta heading' },
        { text: 'eta plain gamma' },
        { text: 'clear me', html: '<h2><strong>clear me</strong></h2>' },
      ],
    });
    await page.reload();
    await cardByTitle(page, 'Rich probe').click();
    const items = itemsOf(page);
    await expect(items).toHaveCount(6);

    // Ctrl+B toggles (step 1): on, off, and on again.
    await selectAll(items.nth(0));
    await page.keyboard.press('Control+b');
    await expect(items.nth(0).locator('strong')).toHaveText('alpha b');
    await page.keyboard.press('Control+b');
    await expect(items.nth(0).locator('strong')).toHaveCount(0);
    await page.keyboard.press('Control+b');
    await expect(items.nth(0).locator('strong')).toHaveText('alpha b');

    // Ctrl+I and Ctrl+U on a selection inside an item.
    await caretAt(items.nth(1), 6);
    await page.keyboard.press('Shift+End');
    await page.keyboard.press('Control+i');
    await expect(items.nth(1).locator('em')).toHaveText('italic');
    await selectAll(items.nth(2));
    await page.keyboard.press('Control+u');
    await expect(items.nth(2).locator('u')).toHaveText('epsilon underline');

    // The block format is the whole item's: Ctrl+Alt+1/2/0.
    await items.nth(3).click();
    await page.keyboard.press('Control+Alt+2');
    await expect(items.nth(3)).toHaveAttribute('data-block', 'h2');
    await page.keyboard.press('Control+Alt+0');
    await expect(items.nth(3)).toHaveAttribute('data-block', 'p');
    await page.keyboard.press('Control+Alt+1');
    await expect(items.nth(3)).toHaveAttribute('data-block', 'h1');

    // The A bar acts on the item that has the caret (Keep: H1, H2, Normal,
    // Bold, Italic, Underline, Clear formatting) and leaves the caret there.
    await caretAt(items.nth(4), 4);
    await page.keyboard.press('Shift+ArrowRight');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight');
    const bar = await openFormatBar(page);
    await bar.getByRole('button', { name: 'Bold' }).click();
    await expect(items.nth(4).locator('strong')).toHaveText('plain');
    await expect(bar.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
    await bar.getByRole('button', { name: 'Heading 1' }).click();
    await expect(items.nth(4)).toHaveAttribute('data-block', 'h1');
    await expect(items.nth(4)).toBeFocused();

    // Ctrl+\ clears an item back to Normal text.
    await items.nth(5).click();
    await page.keyboard.press('Control+\\');
    await expect(items.nth(5)).toHaveAttribute('data-block', 'p');
    await expect(items.nth(5).locator('strong')).toHaveCount(0);

    await closeEditor(page);
    // The card draws the marks, and heading items in the heading's size (step 10).
    const card = cardRootByTitle(page, 'Rich probe');
    await expect(card.locator('strong').first()).toHaveText('alpha b');
    await expect(card.locator('em')).toHaveText('italic');
    await expect(card.locator('u')).toHaveText('epsilon underline');
    await expect(card.locator('[data-block="h1"]')).toHaveCount(2);
    await expect(card.locator('[data-block="h1"]').first()).toHaveCSS('font-size', '20px');

    await expect
      .poll(async () => (await serverNote(context, note.id)).items.map((i) => i.html))
      .toEqual([
        '<p><strong>alpha b</strong></p>',
        '<p>delta <em>italic</em></p>',
        '<p><u>epsilon underline</u></p>',
        '<h1>zeta heading</h1>',
        '<h1>eta <strong>plain</strong> gamma</h1>',
        '',
      ]);
  });

  test('a split keeps the marks on both halves; Enter at the end of a heading starts a Normal item; reload keeps it', async ({
    context,
    page,
  }) => {
    const note = await seedNote(context, {
      title: 'Split probe',
      items: [
        { text: 'delta italic', html: '<p><em>delta italic</em></p>' },
        { text: 'alpha b', html: '<p><strong>alpha b</strong></p>' },
        { text: 'zeta heading', html: '<h1>zeta heading</h1>' },
      ],
    });
    await page.reload();
    await cardByTitle(page, 'Split probe').click();
    const items = itemsOf(page);

    // Step 2: "delta |italic" → two italic items.
    await caretAt(items.nth(0), 6);
    await page.keyboard.press('Enter');
    await expect(items).toHaveCount(4);
    await expect(items.nth(0).locator('em')).toHaveText('delta');
    await expect(items.nth(1).locator('em')).toHaveText('italic');
    await expect(items.nth(1)).toBeFocused();

    // "alpha| b" → two bold items.
    await caretAt(items.nth(2), 5);
    await page.keyboard.press('Enter');
    await expect(items.nth(2).locator('strong')).toHaveText('alpha');
    await expect(items.nth(3).locator('strong')).toHaveText('b');

    // Step 3: Enter at the end of a heading item makes a NORMAL item.
    await items.nth(4).click();
    await items.nth(4).press('End');
    await page.keyboard.press('Enter');
    await expect(items).toHaveCount(6);
    await expect(items.nth(5)).toHaveAttribute('data-block', 'p');
    await page.keyboard.type('after heading');
    await expect(items.nth(5)).toHaveText('after heading');

    const expected = [
      ['delta ', '<p><em>delta </em></p>'],
      ['italic', '<p><em>italic</em></p>'],
      ['alpha', '<p><strong>alpha</strong></p>'],
      [' b', '<p><strong> b</strong></p>'],
      ['zeta heading', '<h1>zeta heading</h1>'],
      ['after heading', ''],
    ];
    await expect
      .poll(async () => (await serverNote(context, note.id)).items.map((i) => [i.text, i.html]))
      .toEqual(expected);

    // Step 7: a reload keeps all of it.
    await closeEditor(page);
    await page.reload();
    await cardByTitle(page, 'Split probe').click();
    await expect(itemsOf(page)).toHaveCount(6);
    await expect(itemsOf(page).nth(1).locator('em')).toHaveText('italic');
    await expect(itemsOf(page).nth(4)).toHaveAttribute('data-block', 'h1');
    await expect(itemsOf(page).nth(5)).toHaveAttribute('data-block', 'p');
  });

  test('indent, move and check keep the formatting; a checked item keeps its block and marks, struck through', async ({
    context,
    page,
  }) => {
    const note = await seedNote(context, {
      title: 'Ops probe',
      items: [
        { text: 'one' },
        { text: 'epsilon underline', html: '<p><u>epsilon underline</u></p>' },
        { text: 'zeta heading', html: '<h1>zeta heading</h1>' },
        { text: 'eta plain gamma', html: '<h1>eta <em>plain</em> gamma</h1>' },
      ],
    });
    await page.reload();
    await cardByTitle(page, 'Ops probe').click();
    const items = itemsOf(page);

    // Step 4: Ctrl+] indents, the marks stay.
    await items.nth(1).click();
    await page.keyboard.press('Control+]');
    const epsilonRow = dialogOf(page).locator('[data-indent="1"]');
    await expect(epsilonRow.locator('u')).toHaveText('epsilon underline');

    // Step 5: Ctrl+Shift+O moves the item one position down; it stays a heading.
    await items.nth(2).click();
    await page.keyboard.press('Control+Shift+o');
    await expect(items.nth(3)).toHaveText('zeta heading');
    await expect(items.nth(3)).toHaveAttribute('data-block', 'h1');

    // Step 6: checking moves it to the completed items, block and marks kept, struck.
    await dialogOf(page).getByRole('checkbox', { name: 'eta plain gamma' }).click();
    await expect(dialogOf(page).getByText('1 Completed item', { exact: true })).toBeVisible();
    const done = items.last();
    await expect(done).toHaveAttribute('data-block', 'h1');
    await expect(done.locator('em')).toHaveText('plain');
    await expect(done).toHaveCSS('text-decoration-line', 'line-through');

    await expect
      .poll(async () =>
        (await serverNote(context, note.id)).items.map((i) => [
          i.text,
          i.html,
          i.checked,
          i.indent,
        ]),
      )
      .toEqual([
        ['one', '', false, 0],
        ['epsilon underline', '<p><u>epsilon underline</u></p>', false, 1],
        ['eta plain gamma', '<h1>eta <em>plain</em> gamma</h1>', true, 0],
        ['zeta heading', '<h1>zeta heading</h1>', false, 0],
      ]);

    // Step 7: everything survives a reload.
    await closeEditor(page);
    await page.reload();
    await cardByTitle(page, 'Ops probe').click();
    await expect(dialogOf(page).locator('[data-indent="1"]').locator('u')).toHaveText(
      'epsilon underline',
    );
    await expect(itemsOf(page).last()).toHaveAttribute('data-block', 'h1');
    await expect(dialogOf(page).getByRole('checkbox', { name: 'eta plain gamma' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('Hide checkboxes asks about checked items, then keeps every item as a paragraph or heading; Show checkboxes brings them back', async ({
    context,
    page,
  }) => {
    const note = await seedNote(context, {
      title: 'Convert probe',
      items: [
        { text: 'alpha', html: '<p><strong>alpha</strong></p>' },
        { text: ' b' },
        { text: 'delta ', html: '<p><em>delta </em></p>', indent: 1 },
        { text: 'zeta heading', html: '<h1>zeta heading</h1>' },
        { text: 'eta plain gamma', html: '<h1>eta plain gamma</h1>', checked: true },
      ],
    });
    await page.reload();
    await cardByTitle(page, 'Convert probe').click();
    const dialog = dialogOf(page);

    // Step 8: with a checked item Keep asks first — Delete / Keep / ×. The ×
    // calls the whole thing off.
    const hide = async () => {
      await dialog.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Hide checkboxes' }).click();
    };
    await hide();
    const ask = page.getByRole('alertdialog');
    await expect(ask.getByText('Delete checked items')).toBeVisible();
    await expect(ask.getByRole('button', { name: 'Delete' })).toBeVisible();
    await expect(ask.getByRole('button', { name: 'Keep' })).toBeVisible();
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(itemsOf(page)).toHaveCount(5);

    await hide();
    await ask.getByRole('button', { name: 'Keep' }).click();
    await expect(itemsOf(page)).toHaveCount(0);
    const body = dialog.locator('.tiptap');
    await expect(body.locator('strong')).toHaveText('alpha');
    await expect(body.locator('h1')).toHaveCount(2);
    await expect
      .poll(async () => (await serverNote(context, note.id)).bodyHtml)
      .toBe(
        '<p><strong>alpha</strong></p><p> b</p><p><em>delta </em></p><h1>zeta heading</h1><h1>eta plain gamma</h1>',
      );

    // Step 9: Show checkboxes — every paragraph or heading is an unchecked,
    // unindented item with its marks.
    await dialog.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Show checkboxes' }).click();
    await expect(itemsOf(page)).toHaveCount(5);
    await expect(itemsOf(page).nth(0).locator('strong')).toHaveText('alpha');
    await expect(itemsOf(page).nth(3)).toHaveAttribute('data-block', 'h1');
    await expect(dialog.locator('[data-indent="1"]')).toHaveCount(0);
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0);

    await closeEditor(page);
    await page.reload();
    const rows = async () =>
      (await serverNote(context, note.id)).items.map((i) => [i.text, i.html, i.checked, i.indent]);
    await expect.poll(rows).toEqual([
      ['alpha', '<p><strong>alpha</strong></p>', false, 0],
      [' b', '', false, 0],
      ['delta ', '<p><em>delta </em></p>', false, 0],
      ['zeta heading', '<h1>zeta heading</h1>', false, 0],
      ['eta plain gamma', '<h1>eta plain gamma</h1>', false, 0],
    ]);
  });

  test('"Delete" in the dialog drops the checked items before converting', async ({
    context,
    page,
  }) => {
    const note = await seedNote(context, {
      title: 'Delete probe',
      items: [
        { text: 'kept', html: '<h2>kept</h2>' },
        { text: 'gone', checked: true },
      ],
    });
    await page.reload();
    // The card's "1 Completed item" toggle covers its middle: open by the title.
    await openNoteCard(page, 'Delete probe');
    await dialogOf(page).getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Hide checkboxes' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect
      .poll(async () => (await serverNote(context, note.id)).bodyHtml)
      .toBe('<h2>kept</h2>');
  });
});

test('item formatting made offline survives a reload and replays when the server is back', async ({
  context,
  page,
}) => {
  await installOfflineSwitch(context);
  await signUpFreshUser(context);
  await enableExtras(context); // writing offline is an OpenKeep extra
  const note = await seedNote(context, {
    title: 'Offline rich',
    items: [{ text: 'bold me' }, { text: 'heading me' }],
  });
  await page.goto('/');
  await cardByTitle(page, 'Offline rich').click();
  await expect(itemsOf(page)).toHaveCount(2);

  await goOffline(context, page);
  await selectAll(itemsOf(page).nth(0));
  await page.keyboard.press('Control+b');
  await itemsOf(page).nth(1).click();
  await page.keyboard.press('Control+Alt+1');
  await expect(itemsOf(page).nth(1)).toHaveAttribute('data-block', 'h1');
  // With the extras on, Escape in an item steps out of its field first.
  await dialogOf(page).getByRole('button', { name: 'Close' }).click();
  await expect(dialogOf(page)).toHaveCount(0);

  // Still offline, a reload shows the edits, which wait in the outbox.
  await page.reload();
  await expect(cardByTitle(page, 'Offline rich')).toBeVisible({ timeout: 30_000 });
  await expect(cardRootByTitle(page, 'Offline rich').locator('strong')).toHaveText('bold me');
  expect((await serverNote(context, note.id)).items.map((i) => i.html)).toEqual(['', '']);

  await goOnline(context, page);
  await expect
    .poll(async () => (await serverNote(context, note.id)).items.map((i) => i.html), {
      timeout: 20_000,
    })
    .toEqual(['<p><strong>bold me</strong></p>', '<h1>heading me</h1>']);
});

test.describe('the composer right after "New list" (COMP-03)', () => {
  test.beforeEach(async ({ context, page }) => {
    await signUpFreshUser(context);
    await page.goto('/');
    await expect(page.getByLabel('Take a note…')).toBeVisible();
  });

  test('Undo is live and goes back to a text note, Redo brings the list back, and the A bar formats items', async ({
    context,
    page,
  }) => {
    await page.getByRole('button', { name: 'New list' }).click();
    const composer = composerOf(page);
    const undo = composer.getByRole('button', { name: 'Undo', exact: true });
    const redo = composer.getByRole('button', { name: 'Redo', exact: true });
    const item = composer.getByRole('textbox', { name: 'List item' });
    await expect(item).toBeFocused();
    await expect(undo).toBeEnabled();
    await expect(redo).toBeDisabled();
    await expect(composer.getByRole('button', { name: 'Formatting options' })).toBeEnabled();

    await undo.click();
    await expect(item).toHaveCount(0);
    await expect(composer.getByRole('textbox', { name: 'Take a note…' })).toBeVisible();
    await expect(redo).toBeEnabled();

    await redo.click();
    await expect(item).toHaveCount(1);
    await expect(item).toBeFocused();

    // The A bar works on the list item, as in Keep.
    await page.getByLabel('Title', { exact: true }).fill('Composed rich');
    await item.click();
    await page.keyboard.type('milk and eggs');
    await page.keyboard.press('Shift+Home');
    await composer.getByRole('button', { name: 'Formatting options' }).click();
    await composer
      .getByRole('toolbar', { name: 'Formatting options' })
      .getByRole('button', { name: 'Bold' })
      .click();
    await expect(item.locator('strong')).toHaveText('milk and eggs');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('flour');
    await page.keyboard.press('Control+Alt+1');
    await expect(composer.getByRole('textbox', { name: 'List item' }).nth(1)).toHaveAttribute(
      'data-block',
      'h1',
    );
    // Typing in the rows is undoable too.
    await page.keyboard.press('Control+z');
    await expect(composer.getByRole('textbox', { name: 'List item' }).nth(1)).toHaveAttribute(
      'data-block',
      'p',
    );
    await page.keyboard.press('Control+y');

    await composer.getByRole('button', { name: 'Close' }).click();
    const card = cardRootByTitle(page, 'Composed rich');
    await expect(card.locator('strong')).toHaveText('milk and eggs');
    await expect(card.locator('[data-block="h1"]')).toHaveText('flour');
    const created = await composedNote(context, 'Composed rich');
    expect(created.items.map((i) => i.html)).toEqual([
      '<p><strong>milk and eggs</strong></p>',
      '<h1>flour</h1>',
    ]);
  });
});

test.describe('text and a checklist in one note (R13)', () => {
  test('with extras on: a checklist under a note’s text, both halves saved, searched and converted', async ({
    context,
    page,
  }) => {
    await signUpFreshUser(context);
    await enableExtras(context);
    const note = await seedNote(context, {
      type: 'text',
      title: 'Trip',
      bodyHtml: '<p>Pack <em>light</em>.</p>',
    });
    await page.goto('/');
    await cardByTitle(page, 'Trip').click();
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: 'More', exact: true }).click();
    // Keep's "Show checkboxes" is still there; the extra sits beside it.
    await expect(page.getByRole('menuitem', { name: 'Show checkboxes' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Add checkboxes' }).click();
    await expect(itemsOf(page)).toHaveCount(1);
    await expect(itemsOf(page)).toBeFocused();
    await page.keyboard.type('socks');
    await page.keyboard.press('Enter');
    await page.keyboard.type('tent');
    await expect(dialog.locator('.tiptap')).toHaveText('Pack light.');

    // The text still edits, above the list.
    await dialog.locator('.tiptap').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Really.');
    await expect
      .poll(async () => {
        const n = await serverNote(context, note.id);
        return [n.type, n.bodyHtml, n.items.map((i) => i.text)];
      })
      .toEqual(['list', '<p>Pack <em>light</em>. Really.</p>', ['socks', 'tent']]);

    // axe on the mixed editor with the item format bar open, light then dark.
    await itemsOf(page).nth(0).click();
    await openFormatBar(page);
    await expectNoSeriousViolations(page, 'mixed editor light');
    // The caret is still in the item, where Escape would only step out of it (extras).
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const card = cardRootByTitle(page, 'Trip');
    await expect(card.getByText('Pack light. Really.')).toBeVisible();
    await expect(card.getByRole('checkbox', { name: 'socks' })).toBeVisible();

    // Search finds it by either half.
    for (const q of ['socks', 'really']) {
      await page.goto(`/search?q=${q}`);
      await expect(cardByTitle(page, 'Trip')).toBeVisible();
    }

    await page.goto('/');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
    await cardByTitle(page, 'Trip').click();
    await expect(itemsOf(page)).toHaveCount(2);
    await itemsOf(page).nth(0).click();
    await openFormatBar(page);
    await expectNoSeriousViolations(page, 'mixed editor dark');

    // Hide checkboxes folds the list into the text, after it (extras: bullets).
    await dialog.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Hide checkboxes' }).click();
    await expect
      .poll(async () => (await serverNote(context, note.id)).bodyHtml)
      .toBe('<p>Pack <em>light</em>. Really.</p><ul><li>socks</li><li>tent</li></ul>');
  });

  test('with extras on, the composer makes a mixed note: text, then its checklist', async ({
    context,
    page,
  }) => {
    await signUpFreshUser(context);
    await enableExtras(context);
    await page.goto('/');
    await page.getByLabel('Take a note…').click();
    await page.getByLabel('Title', { exact: true }).fill('Mixed draft');
    await page.getByRole('textbox', { name: 'Take a note…' }).fill('Some text first');
    await composerOf(page).getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Add checkboxes' }).click();
    const rows = composerOf(page).getByRole('textbox', { name: 'List item' });
    await expect(rows).toBeFocused();
    await page.keyboard.type('first item');
    await composerOf(page).getByRole('button', { name: 'Close' }).click();

    const card = cardRootByTitle(page, 'Mixed draft');
    await expect(card.getByText('Some text first')).toBeVisible();
    await expect(card.getByRole('checkbox', { name: 'first item' })).toBeVisible();
    const created = await composedNote(context, 'Mixed draft');
    expect(created.type).toBe('list');
    expect(created.bodyHtml).toBe('<p>Some text first</p>');
    expect(created.items.map((i) => i.text)).toEqual(['first item']);
  });

  test('with extras off: the creation UI is Keep’s, and an existing mixed note shows and edits both halves', async ({
    context,
    page,
  }) => {
    await signUpFreshUser(context);
    const note = await seedNote(context, {
      title: 'Made with extras',
      bodyHtml: '<p>Above the list</p>',
      items: [{ text: 'first' }, { text: 'second', html: '<p><strong>second</strong></p>' }],
    });
    await page.goto('/');
    const card = cardRootByTitle(page, 'Made with extras');
    await expect(card.getByText('Above the list')).toBeVisible();
    await expect(card.getByRole('checkbox', { name: 'second' })).toBeVisible();

    await cardByTitle(page, 'Made with extras').click();
    const dialog = dialogOf(page);
    await expect(dialog.locator('.tiptap')).toHaveText('Above the list');
    await expect(itemsOf(page)).toHaveCount(2);
    await dialog.locator('.tiptap').click();
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await itemsOf(page).nth(0).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' item');
    await expect
      .poll(async () => {
        const n = await serverNote(context, note.id);
        return [n.bodyHtml, n.items.map((i) => [i.text, i.html])];
      })
      .toEqual([
        '<p>Above the list!</p>',
        [
          ['first item', ''],
          ['second', '<p><strong>second</strong></p>'],
        ],
      ]);

    // No mixed-note creation without the extras: the menu is Keep's.
    await dialog.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Hide checkboxes' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Add text' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Add checkboxes' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await closeEditor(page);

    await page.getByLabel('Take a note…').click();
    await composerOf(page).getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Show checkboxes' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Add checkboxes' })).toHaveCount(0);
  });
});

async function expectNoSeriousViolations(page: Page, context: string) {
  await settleAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .exclude('.tiptap')
    .analyze();
  const serious = results.violations.filter(
    (v: { impact?: string | null }) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    serious,
    `${context}: ${serious.map((v: { id: string; nodes: unknown[] }) => `${v.id} (${v.nodes.length})`).join(', ')}`,
  ).toEqual([]);
}
