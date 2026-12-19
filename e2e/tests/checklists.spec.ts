import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';

/** The editor morphs open from its card; pixel math has to wait for it to land. */
async function settledEditor(page: Page) {
  const dialog = page.getByRole('dialog');
  let previous = -1;
  await expect
    .poll(async () => {
      const width = (await dialog.boundingBox())?.width ?? -1;
      const settled = width > 0 && width === previous;
      previous = width;
      return settled;
    })
    .toBe(true);
  return dialog;
}

/**
 * Drag a checklist row's handle `dx` px horizontally. `dragTo` rather than raw
 * mouse moves: only the former starts a native HTML5 drag under Chromium. It
 * releases the pointer *on an element* and refuses one that something else
 * covers, so the target is whichever surface is really on top at the drop point
 * — a drop past the editor's edge lands on the scrim.
 */
async function dragRowHandle(page: Page, handle: Locator, dx: number) {
  const box = await handle.boundingBox();
  if (!box) throw new Error('drag handle has no box');
  const x = box.x + box.width / 2 + dx;
  const y = box.y + box.height / 2;
  const dialog = page.getByRole('dialog');
  const dialogBox = await dialog.boundingBox();
  const overEditor = !!dialogBox && x >= dialogBox.x && x <= dialogBox.x + dialogBox.width;
  const target = overEditor ? dialog : page.locator('.editor-scrim');
  const targetBox = await target.boundingBox();
  if (!targetBox) throw new Error('drop target has no box');
  await handle.dragTo(target, { targetPosition: { x: x - targetBox.x, y: y - targetBox.y } });
}

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('checklist lifecycle: compose list, split, check to completed, uncheck all, delete checked', async ({
  page,
}) => {
  // Compose a list via the "New list" composer button.
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Shopping');
  const firstRow = page.getByRole('textbox', { name: 'List item' }).last();
  await firstRow.fill('Milk');
  await firstRow.press('Enter');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('Bread');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
  await expect(cardByTitle(page, 'Shopping')).toBeVisible();
  await expect(page.getByText('Milk')).toBeVisible();

  // Open the editor and Enter-split "Bread" into "Br" + "ead".
  await cardByTitle(page, 'Shopping').click();
  const dialog = page.getByRole('dialog');
  const bread = dialog.getByRole('textbox', { name: 'List item' }).nth(1);
  await bread.click();
  await bread.press('Home');
  await bread.press('ArrowRight');
  await bread.press('ArrowRight');
  await bread.press('Enter');
  await expect(dialog.getByRole('textbox', { name: 'List item' })).toHaveCount(3);
  const rows = dialog.getByRole('textbox', { name: 'List item' });
  await expect(rows.nth(1)).toHaveValue('Br');
  await expect(rows.nth(2)).toHaveValue('ead');

  // Check "Milk" → moves into the Completed section with strikethrough.
  await dialog.getByRole('checkbox', { name: 'Milk' }).check();
  await expect(dialog.getByText('1 Completed item', { exact: true })).toBeVisible();

  // Uncheck all via the more menu.
  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Uncheck all items' }).click();
  await expect(dialog.getByText('Completed item')).toHaveCount(0);

  // Check one again and delete checked.
  await dialog.getByRole('checkbox', { name: 'Br', exact: true }).check();
  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete checked items' }).click();
  await expect(dialog.getByRole('textbox', { name: 'List item' })).toHaveCount(2);

  await page.keyboard.press('Escape');
  // The editor morphs back onto its card — wait it out before reading the card.
  await expect(dialog).toHaveCount(0);
  // Card shows remaining items.
  await expect(page.getByText('Milk')).toBeVisible();
  await expect(page.getByText('ead')).toBeVisible();
});

test('indent rules: first item cannot indent; Tab indents; parent check cascades', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Nested');
  const row = page.getByRole('textbox', { name: 'List item' }).last();
  await row.fill('Parent');
  await row.press('Enter');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('Child');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await cardByTitle(page, 'Nested').click();
  const dialog = page.getByRole('dialog');
  const items = dialog.getByRole('textbox', { name: 'List item' });

  // First item: Tab is a no-op.
  await items.nth(0).click();
  await items.nth(0).press('Tab');
  // Second item: Tab indents.
  await items.nth(1).click();
  await items.nth(1).press('Tab');
  await page.waitForTimeout(400);

  // Parent check cascades to the indented child.
  await dialog.getByRole('checkbox', { name: 'Parent' }).check();
  await expect(dialog.getByText('2 Completed items', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('dragging an item sideways indents and un-indents it', async ({ page }) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Drag indent');
  const row = page.getByRole('textbox', { name: 'List item' }).last();
  await row.fill('Parent');
  await row.press('Enter');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('Child');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await cardByTitle(page, 'Drag indent').click();
  const dialog = await settledEditor(page);
  const rows = dialog.locator('[data-indent]');
  const handles = dialog.getByRole('button', { name: 'Drag item' });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toHaveAttribute('data-indent', '0');

  // Right past the threshold: indented, no reorder (it never left its own row).
  const indented = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/items/'),
  );
  await dragRowHandle(page, handles.nth(1), 60);
  await expect(rows.nth(1)).toHaveAttribute('data-indent', '1');
  await expect(rows.nth(1).getByRole('textbox')).toHaveValue('Child');
  await indented;

  // And it is the server's answer, not just local state.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await cardByTitle(page, 'Drag indent').click();
  await settledEditor(page);
  await expect(rows.nth(1)).toHaveAttribute('data-indent', '1');

  // Left again: back to level 0.
  await dragRowHandle(page, handles.nth(1), -60);
  await expect(rows.nth(1)).toHaveAttribute('data-indent', '0');

  // The first item is never indentable, however far right the pointer goes.
  await dragRowHandle(page, handles.nth(0), 60);
  await expect(rows.nth(0)).toHaveAttribute('data-indent', '0');
  await page.keyboard.press('Escape');
});

test('dragging an item down lands it in the slot the list opened for it', async ({ page }) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Drag order');
  for (const text of ['One', 'Two', 'Three']) {
    const row = page.getByRole('textbox', { name: 'List item' }).last();
    await row.fill(text);
    if (text !== 'Three') await row.press('Enter');
  }
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await cardByTitle(page, 'Drag order').click();
  const dialog = await settledEditor(page);
  const rows = dialog.locator('[data-indent]');
  const handles = dialog.getByRole('button', { name: 'Drag item' });
  await expect(rows).toHaveCount(3);

  // The bottom half of "Two" reads as "after Two" — one slot down, not two.
  // The row is lifted out of the list first, so the slot it lands in is the one
  // the list is already holding open on screen.
  const box = await rows.nth(1).boundingBox();
  if (!box) throw new Error('row has no box');
  const moved = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/items/'),
  );
  await handles.nth(0).dragTo(rows.nth(1), {
    targetPosition: { x: box.width / 2, y: box.height - 2 },
  });
  await expect(rows.nth(0).getByRole('textbox')).toHaveValue('Two');
  await expect(rows.nth(1).getByRole('textbox')).toHaveValue('One');
  await expect(rows.nth(2).getByRole('textbox')).toHaveValue('Three');
  await moved;

  // And it is the order the server kept, not just the preview.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await cardByTitle(page, 'Drag order').click();
  await settledEditor(page);
  await expect(rows.nth(0).getByRole('textbox')).toHaveValue('Two');
  await expect(rows.nth(1).getByRole('textbox')).toHaveValue('One');
  await expect(rows.nth(2).getByRole('textbox')).toHaveValue('Three');
  await page.keyboard.press('Escape');
});

test('card checkboxes tick items without opening the note', async ({ page }) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Tick me');
  const firstRow = page.getByRole('textbox', { name: 'List item' }).last();
  await firstRow.fill('Milk');
  await firstRow.press('Enter');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('Bread');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  // Ticking straight from the closed card: no editor, item moves to Completed.
  // The boxes are real checkboxes named by their item (Keep: role checkbox).
  const card = cardRootByTitle(page, 'Tick me');
  const milk = card.getByRole('checkbox', { name: 'Milk' });
  await expect(milk).toHaveAttribute('aria-checked', 'false');
  await milk.click();
  await expect(card.getByText('1 Completed item', { exact: true })).toBeVisible();
  await expect(milk).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Unticking works from the Completed group too, and the change is persisted.
  await milk.click();
  await expect(card.getByText('Completed item')).toHaveCount(0);
  await card.getByRole('checkbox', { name: 'Bread' }).click();
  await page.reload();
  await expect(
    cardRootByTitle(page, 'Tick me').getByRole('checkbox', { name: 'Bread' }),
  ).toHaveAttribute('aria-checked', 'true');
});

test('a list card follows Keep’s tab order, and the keyboard ticks items without opening it', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Groceries');
  for (const text of ['Beans', 'Eggs', 'Rice']) {
    const row = page.getByRole('textbox', { name: 'List item' }).last();
    await row.fill(text);
    await row.press('Enter');
  }
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
  const card = cardRootByTitle(page, 'Groceries');
  await card.getByRole('checkbox', { name: 'Rice' }).click();
  await expect(card.getByRole('button', { name: '1 Completed item' })).toBeVisible();

  // Keep (measured): the card, select, pin, the open items' boxes, the
  // completed toggle, the ticked items' boxes, then the toolbar.
  await cardByTitle(page, 'Groceries').focus();
  const order: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    order.push(
      await page.evaluate<string>(`(() => {
        const el = document.activeElement;
        return (el.getAttribute('role') ?? el.tagName.toLowerCase()) + ':' +
          (el.getAttribute('aria-label') ?? el.textContent.trim());
      })()`),
    );
  }
  expect(order).toEqual([
    'button:Select note',
    'button:Pin note',
    'checkbox:Beans',
    'checkbox:Eggs',
    'button:1 Completed item',
    'checkbox:Rice',
    'button:Background options',
    'button:Remind me',
    'button:Collaborator',
    'button:Add image',
    'button:Archive',
    'button:More',
  ]);

  // Space and Enter on a box tick and untick it in place; the note stays shut.
  const beans = card.getByRole('checkbox', { name: 'Beans' });
  await beans.focus();
  await page.keyboard.press('Space');
  await expect(beans).toHaveAttribute('aria-checked', 'true');
  await expect(card.getByRole('button', { name: '2 Completed items' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await card.getByRole('checkbox', { name: 'Beans' }).focus();
  await page.keyboard.press('Enter');
  await expect(beans).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The completed toggle folds the ticked items away on the card.
  const toggle = card.getByRole('button', { name: '1 Completed item' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(card.getByRole('checkbox', { name: 'Rice' })).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await toggle.press('Enter');
  await expect(card.getByRole('checkbox', { name: 'Rice' })).toBeVisible();

  // The ticks were saved, not just drawn.
  await page.reload();
  await expect(
    cardRootByTitle(page, 'Groceries').getByRole('checkbox', { name: 'Rice' }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    cardRootByTitle(page, 'Groceries').getByRole('checkbox', { name: 'Beans' }),
  ).toHaveAttribute('aria-checked', 'false');

  // Enter on the card itself opens the note.
  await cardByTitle(page, 'Groceries').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('convert text ↔ list from the card menu', async ({ page }) => {
  await page.getByLabel('Take a note…').click();
  await page.getByLabel('Title', { exact: true }).fill('Convert me');
  await page.getByRole('textbox', { name: 'Take a note…' }).fill('alpha\nbeta');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await cardRootByTitle(page, 'Convert me').hover();
  await cardRootByTitle(page, 'Convert me')
    .getByRole('button', { name: 'More', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Show checkboxes' }).click();

  await cardByTitle(page, 'Convert me').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox', { name: 'List item' })).toHaveCount(2);

  // Hide checkboxes from the editor more menu → back to text.
  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Hide checkboxes' }).click();
  await expect(dialog.locator('.tiptap')).toContainText('alpha');
  await page.keyboard.press('Escape');
});

test('n/p select a list item and Shift+N/Shift+P move it', async ({ context, page }) => {
  // Stepping out of an item with Escape is an OpenKeep extra; in Keep it closes the note.
  await enableExtras(context);
  await page.reload();
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Keys');
  const alpha = page.getByRole('textbox', { name: 'List item' }).last();
  await alpha.fill('Alpha');
  await alpha.press('Enter');
  const bravo = page.getByRole('textbox', { name: 'List item' }).last();
  await bravo.fill('Bravo');
  await bravo.press('Enter');
  await page.getByRole('textbox', { name: 'List item' }).last().fill('Charlie');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await cardByTitle(page, 'Keys').click();
  const dialog = await settledEditor(page);
  const items = dialog.getByRole('textbox', { name: 'List item' });
  const selected = dialog.locator('[data-selected="true"]');
  await expect(items).toHaveCount(3);

  // Editors open with a field focused, where every bare letter is a letter:
  // Escape steps out of the field onto the item it was in.
  await items.nth(0).click();
  await page.keyboard.press('Escape');
  await expect(selected.getByRole('textbox')).toHaveValue('Alpha');
  await expect(dialog).toBeVisible();

  // n walks down and stops at the bottom; p walks back.
  await page.keyboard.press('n');
  await page.keyboard.press('n');
  await expect(selected.getByRole('textbox')).toHaveValue('Charlie');
  await page.keyboard.press('n');
  await expect(selected.getByRole('textbox')).toHaveValue('Charlie');
  await page.keyboard.press('p');
  await expect(selected.getByRole('textbox')).toHaveValue('Bravo');

  // Shift+N moves the selected item down, and the selection travels with it.
  const moved = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/items/'),
  );
  await page.keyboard.press('Shift+N');
  await expect(items.nth(1)).toHaveValue('Charlie');
  await expect(items.nth(2)).toHaveValue('Bravo');
  await expect(selected.getByRole('textbox')).toHaveValue('Bravo');
  await moved;

  // Shift+P twice takes it to the top; the third press has nowhere to go.
  await page.keyboard.press('Shift+P');
  await page.keyboard.press('Shift+P');
  await expect(items.nth(0)).toHaveValue('Bravo');
  await page.keyboard.press('Shift+P');
  await expect(items.nth(0)).toHaveValue('Bravo');
  await expect(items.nth(1)).toHaveValue('Alpha');

  // Enter hands the keystrokes back to the row's own field, where n is a letter
  // again — the whole reason the selection is a focus of its own.
  await page.keyboard.press('Enter');
  await expect(selected).toHaveCount(0);
  await page.keyboard.type('n');
  await expect(items.nth(0)).toHaveValue('Bravon');

  // And from the field, Escape is still one step from closing the note.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // The moves were the server's, not just the open editor's.
  await page.reload();
  await cardByTitle(page, 'Keys').click();
  await settledEditor(page);
  const reopened = page.getByRole('dialog').getByRole('textbox', { name: 'List item' });
  await expect(reopened.nth(0)).toHaveValue('Bravon');
  await expect(reopened.nth(1)).toHaveValue('Alpha');
  await expect(reopened.nth(2)).toHaveValue('Charlie');
  await page.keyboard.press('Escape');
});

test('settings dialog toggles move-checked behavior', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Settings')).toBeVisible();

  const moveChecked = dialog.getByRole('checkbox', {
    name: 'Move checked items to bottom',
  });
  await expect(moveChecked).toBeChecked();
  await moveChecked.uncheck();
  // Keep applies nothing until Save.
  await dialog.getByRole('button', { name: 'Save' }).click();

  // With the setting off, checked items stay inline (no Completed section).
  await page.getByRole('button', { name: 'New list' }).click();
  const row = page.getByRole('textbox', { name: 'List item' }).last();
  await row.fill('inline item');
  await page.getByLabel('Title', { exact: true }).fill('Inline check');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await cardByTitle(page, 'Inline check').click();
  const editor = page.getByRole('dialog');
  await editor.getByRole('checkbox', { name: 'inline item' }).check();
  await expect(editor.getByText('Completed item')).toHaveCount(0);
  await expect(editor.getByRole('textbox', { name: 'List item' })).toHaveValue('inline item');
  await page.keyboard.press('Escape');
});

test('composer list: the add row appends an item and the handle reorders rows', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Packing');
  const rows = page.getByRole('textbox', { name: 'List item' });
  await rows.last().fill('Alpha');

  // The "List item" add row appends an empty row and takes the caret with it.
  await page.getByRole('button', { name: 'List item' }).click();
  await expect(rows).toHaveCount(2);
  await page.keyboard.type('Bravo');
  await expect(rows.nth(1)).toHaveValue('Bravo');

  // Drag Bravo's handle onto Alpha's top half: it lands above.
  const handles = page.getByRole('button', { name: 'Drag item' });
  await handles.nth(1).dragTo(rows.first(), { targetPosition: { x: 10, y: 2 } });
  await expect(rows.first()).toHaveValue('Bravo');
  await expect(rows.nth(1)).toHaveValue('Alpha');

  // The saved note keeps the dragged order.
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
  await cardByTitle(page, 'Packing').click();
  const items = page.getByRole('dialog').getByRole('textbox', { name: 'List item' });
  await expect(items.nth(0)).toHaveValue('Bravo');
  await expect(items.nth(1)).toHaveValue('Alpha');
  await page.keyboard.press('Escape');
});

test('hiding checkboxes on a list with ticked items asks first (Keep), and Keep turns items into lines', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Ask first');
  for (const text of ['one', 'two', 'three']) {
    const row = page.getByRole('textbox', { name: 'List item' }).last();
    await row.fill(text);
    await row.press('Enter');
  }
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
  await cardRootByTitle(page, 'Ask first').getByRole('checkbox', { name: 'one' }).click();

  const openMenu = async () => {
    await cardRootByTitle(page, 'Ask first').hover();
    await cardRootByTitle(page, 'Ask first')
      .getByRole('button', { name: 'More', exact: true })
      .click();
    await page.getByRole('menuitem', { name: 'Hide checkboxes' }).click();
  };

  // ✕ calls the conversion off: still a list.
  await openMenu();
  const ask = page.getByRole('alertdialog', { name: 'Delete checked items' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(ask).toBeHidden();
  await expect(cardRootByTitle(page, 'Ask first').getByRole('checkbox')).toHaveCount(3);

  // Keep: plain lines, the ticked item last, nothing deleted.
  await openMenu();
  await ask.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(cardRootByTitle(page, 'Ask first').getByRole('checkbox')).toHaveCount(0);
  await expect(cardRootByTitle(page, 'Ask first')).toContainText('two');
  const lines = await cardRootByTitle(page, 'Ask first').locator('.note-body p').allInnerTexts();
  expect(lines).toEqual(['two', 'three', 'one']);
});

test('hiding checkboxes and choosing Delete drops the ticked items', async ({ page }) => {
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Drop ticked');
  for (const text of ['keep me', 'drop me']) {
    const row = page.getByRole('textbox', { name: 'List item' }).last();
    await row.fill(text);
    await row.press('Enter');
  }
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
  await cardRootByTitle(page, 'Drop ticked').getByRole('checkbox', { name: 'drop me' }).click();
  await cardRootByTitle(page, 'Drop ticked').hover();
  await cardRootByTitle(page, 'Drop ticked')
    .getByRole('button', { name: 'More', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Hide checkboxes' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(cardRootByTitle(page, 'Drop ticked').getByRole('checkbox')).toHaveCount(0);
  await expect(cardRootByTitle(page, 'Drop ticked').locator('.note-body p')).toHaveText([
    'keep me',
  ]);
});

test('settings apply on Save and Cancel throws the changes away, as in Keep', async ({ page }) => {
  const open = async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('menuitem', { name: 'Settings' }).click();
    return page.getByRole('dialog');
  };
  let dialog = await open();
  const addToBottom = () => dialog.getByRole('checkbox', { name: 'Add new items to the bottom' });
  await expect(addToBottom()).toBeChecked();
  await addToBottom().click();
  await expect(addToBottom()).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  dialog = await open();
  await expect(addToBottom()).toBeChecked();
  await addToBottom().click();
  await dialog.getByRole('button', { name: 'Save' }).click();

  dialog = await open();
  await expect(addToBottom()).not.toBeChecked();
  // Keep's list of boxes, and none of OpenKeep's own sections without extras.
  await expect(dialog.getByRole('checkbox', { name: 'Enable dark theme' })).toBeVisible();
  await expect(dialog.getByText('Danger zone')).toHaveCount(0);
  await expect(dialog.getByText('Reminder defaults')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('a Shift+N move is one PATCH and one undo step, and the ? dialog lists the four', async ({
  context,
  page,
}) => {
  await enableExtras(context);
  await page.reload();
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Undoable');
  for (const [i, text] of ['Alpha', 'Bravo', 'Charlie'].entries()) {
    const row = page.getByRole('textbox', { name: 'List item' }).last();
    await row.fill(text);
    if (i < 2) await row.press('Enter');
  }
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await openNoteCard(page, 'Undoable');
  const dialog = await settledEditor(page);
  const items = dialog.getByRole('textbox', { name: 'List item' });
  await expect(items).toHaveCount(3);
  await items.nth(0).click();
  await page.keyboard.press('Escape');

  const patches: unknown[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && r.url().includes('/items/')) patches.push(r.postDataJSON());
  });
  const moved = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/items/'),
  );
  await page.keyboard.press('Shift+N');
  await moved;
  await expect(items.nth(0)).toHaveValue('Bravo');
  await expect(items.nth(1)).toHaveValue('Alpha');
  // Position and indent travel together, in one request.
  expect(patches).toHaveLength(1);
  expect(patches[0]).toHaveProperty('position');

  // The move is a single step back.
  await dialog.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(items.nth(0)).toHaveValue('Alpha');
  await expect(items.nth(1)).toHaveValue('Bravo');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Refresh' }).focus();
  await page.keyboard.press('Shift+Slash');
  const help = page.getByRole('dialog');
  for (const row of [
    'Navigate to next list item',
    'Navigate to previous list item',
    'Move list item to next position',
    'Move list item to previous position',
  ]) {
    await expect(help.getByText(row, { exact: true })).toBeVisible();
  }
});
