import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('keyboard-only journey: ? help, j/k focus, Enter open, Ctrl+Enter close, e archive', async ({
  page,
}) => {
  await composeNote(page, { title: 'First note', body: 'one' });
  await composeNote(page, { title: 'Second note', body: 'two' });
  await page.getByRole('button', { name: 'Refresh' }).focus(); // blur composer

  // ? opens Keep's shortcuts dialog, with Keep's rows and keys.
  await page.keyboard.press('Shift+Slash');
  await expect(page.getByRole('dialog').getByText('Keyboard shortcuts')).toBeVisible();
  // Keep names each row by its title and its spoken description.
  await expect(
    page.getByRole('row', {
      name: 'Navigate to next/previous list item Press Ctrl plus p for previous and Ctrl plus o for next',
    }),
  ).toContainText('Ctrl + o / p');
  await expect(
    page.getByRole('row', {
      name: 'Move list item to next/previous position Press Ctrl plus shift plus o for previous and Ctrl plus shift plus p for next',
    }),
  ).toContainText('Ctrl + Shift + o / p');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // j focuses newest (Second), j again → First; k back up.
  await page.keyboard.press('j');
  await expect(cardByTitle(page, 'Second note')).toBeFocused();
  await page.keyboard.press('j');
  await expect(cardByTitle(page, 'First note')).toBeFocused();
  await page.keyboard.press('k');
  await expect(cardByTitle(page, 'Second note')).toBeFocused();

  // Enter opens the focused note; Ctrl+Enter closes it.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // e archives the still-focused note (Second) with an undo snackbar.
  await page.keyboard.press('k');
  await page.keyboard.press('e');
  await expect(page.getByText('Note archived')).toBeVisible();
  await expect(cardByTitle(page, 'Second note')).toHaveCount(0);

  // / focuses search (navigating to the search route).
  await page.keyboard.press('/');
  await expect(page.getByPlaceholder('Search', { exact: true })).toBeFocused();
  await expect(page).toHaveURL(/\/#search/);
});

test('Keep default: every card is a tab stop, and the arrows stay put', async ({ page }) => {
  await composeNote(page, { title: 'Stop one', body: '1' });
  await composeNote(page, { title: 'Stop two', body: '2' });
  const stops = page.locator('[data-note-id] [data-card-open][tabindex="0"]');
  await expect(stops).toHaveCount(2);

  await cardByTitle(page, 'Stop two').focus();
  await page.keyboard.press('ArrowRight');
  await expect(cardByTitle(page, 'Stop two')).toBeFocused();
});

test('roving tab stop (OpenKeep extra): one stop per grid, arrows move it', async ({
  context,
  page,
}) => {
  await enableExtras(context);
  await page.reload();
  await composeNote(page, { title: 'Rove one', body: '1' });
  await composeNote(page, { title: 'Rove two', body: '2' });
  await composeNote(page, { title: 'Rove three', body: '3' });
  await page.getByRole('button', { name: 'Refresh' }).focus();

  // The whole grid is a single tab stop — Tab must not walk N cards.
  const stops = page.locator('[data-note-id] [data-card-open][tabindex="0"]');
  await expect(stops).toHaveCount(1);
  await expect(stops).toHaveAttribute('aria-label', 'Rove three'); // newest first

  // Arrows steer it across the columns (newest leftmost).
  await page.keyboard.press('j');
  await expect(cardByTitle(page, 'Rove three')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(cardByTitle(page, 'Rove two')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(cardByTitle(page, 'Rove one')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(cardByTitle(page, 'Rove two')).toBeFocused();

  // The stop follows the focus, and stays alone.
  await expect(stops).toHaveCount(1);
  await expect(stops).toHaveAttribute('aria-label', 'Rove two');

  // Pinning splits the board in two sections — one stop each, not one total.
  await page.keyboard.press('f');
  await expect(page.getByRole('heading', { name: 'Pinned' })).toBeVisible();
  await expect(stops).toHaveCount(2);
});

test('multi-select: x + Ctrl+A + bulk archive via the selection bar', async ({ page }) => {
  await composeNote(page, { title: 'Bulk one', body: '1' });
  await composeNote(page, { title: 'Bulk two', body: '2' });
  await page.getByRole('button', { name: 'Refresh' }).focus();

  // Select via hover checkmark.
  await cardRootByTitle(page, 'Bulk one').hover();
  await cardRootByTitle(page, 'Bulk one').getByRole('button', { name: 'Select note' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();

  // Select the second card as well (x-toggle is exercised further down, after
  // an explicit focus-ring await — pressing it blind flakes).
  await cardRootByTitle(page, 'Bulk two').hover();
  await cardRootByTitle(page, 'Bulk two').getByRole('button', { name: 'Select note' }).click();
  await expect(page.getByText('2 selected')).toBeVisible();

  // Bulk archive.
  await page
    .getByTestId('selection-bar')
    .getByRole('button', { name: 'Archive', exact: true })
    .click();
  await expect(cardByTitle(page, 'Bulk one')).toHaveCount(0);
  await expect(cardByTitle(page, 'Bulk two')).toHaveCount(0);
  await page.getByRole('link', { name: 'Archive' }).click();
  await expect(cardByTitle(page, 'Bulk one')).toBeVisible();

  // Ctrl+A selects all in the archive view; Esc clears.
  await page.getByRole('button', { name: 'Refresh' }).focus();
  await page.keyboard.press('Control+a');
  await expect(page.getByText('2 selected')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('2 selected')).toHaveCount(0);

  // x toggles selection on the keyboard-focused card.
  await page.keyboard.press('j');
  await expect(cardByTitle(page, 'Bulk two')).toBeFocused();
  await page.keyboard.press('x');
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.keyboard.press('x');
  await expect(page.getByText('1 selected')).toHaveCount(0);
});

test('Delete trashes the whole selection with one undo snackbar', async ({ page }) => {
  await composeNote(page, { title: 'Doomed one', body: '1' });
  await composeNote(page, { title: 'Doomed two', body: '2' });
  await page.getByRole('button', { name: 'Refresh' }).focus();

  await page.keyboard.press('Control+a');
  await expect(page.getByText('2 selected')).toBeVisible();

  await page.keyboard.press('Delete');
  await expect(page.getByText('2 notes trashed')).toBeVisible();
  await expect(cardByTitle(page, 'Doomed one')).toHaveCount(0);
  await expect(cardByTitle(page, 'Doomed two')).toHaveCount(0);

  // Undo brings both back.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(cardByTitle(page, 'Doomed one')).toBeVisible();
  await expect(cardByTitle(page, 'Doomed two')).toBeVisible();
});

test('drag-select: a marquee over the grid selects the cards it sweeps', async ({ page }) => {
  await composeNote(page, { title: 'Sweep one', body: '1' });
  await composeNote(page, { title: 'Sweep two', body: '2' });

  const one = await cardRootByTitle(page, 'Sweep one').boundingBox();
  const two = await cardRootByTitle(page, 'Sweep two').boundingBox();
  if (!one || !two) throw new Error('cards not laid out');
  // Start on the background just left of the leftmost card, sweep across both.
  const start = { x: Math.min(one.x, two.x) - 12, y: Math.min(one.y, two.y) + 4 };
  const end = {
    x: Math.max(one.x + one.width, two.x + two.width) - 6,
    y: Math.max(one.y + one.height, two.y + two.height) - 6,
  };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await expect(page.getByTestId('marquee')).toBeVisible();
  await expect(page.getByText('2 selected')).toBeVisible();

  // Escape mid-drag restores the selection the drag started from.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('marquee')).toHaveCount(0);
  await expect(page.getByText('2 selected')).toHaveCount(0);
  await page.mouse.up();

  // Right button drags the same way (Keep's gesture) — and the sweep adds to
  // whatever was already selected.
  await cardRootByTitle(page, 'Sweep one').hover();
  await cardRootByTitle(page, 'Sweep one').getByRole('button', { name: 'Select note' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();

  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up({ button: 'right' });
  await expect(page.getByTestId('marquee')).toHaveCount(0);
  await expect(page.getByText('2 selected')).toBeVisible();

  // The drag must not have opened any card.
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a plain click on empty grid space clears the selection', async ({ page }) => {
  await composeNote(page, { title: 'Clear me', body: '1' });
  await cardRootByTitle(page, 'Clear me').hover();
  await cardRootByTitle(page, 'Clear me').getByRole('button', { name: 'Select note' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();

  // No drag, just a click on the background beside the card (same proven
  // empty spot the marquee test starts from) — Keep deselects.
  const box = await cardRootByTitle(page, 'Clear me').boundingBox();
  if (!box) throw new Error('card not laid out');
  await page.mouse.click(box.x - 12, box.y + 4);
  await expect(page.getByText('1 selected')).toHaveCount(0);
});

test('hovering a toolbar button shows the custom tooltip', async ({ page }) => {
  await expect(page.getByTestId('tooltip')).toHaveCount(0);
  await page.getByRole('button', { name: 'Refresh' }).hover();
  await expect(page.getByTestId('tooltip')).toHaveText('Refresh');
  // Moving off the anchor dismisses it.
  await page.getByLabel('Take a note…').hover();
  await expect(page.getByTestId('tooltip')).toHaveCount(0);
});

test('drag-reorder persists across reload', async ({ page }) => {
  await composeNote(page, { title: 'Alpha', body: 'a' });
  await composeNote(page, { title: 'Beta', body: 'b' });
  // Newest first: Beta, Alpha. Drag Alpha onto Beta (top) → Alpha first.
  const alpha = cardRootByTitle(page, 'Alpha');
  const beta = cardRootByTitle(page, 'Beta');
  await alpha.dragTo(beta, { targetPosition: { x: 120, y: 10 } });
  await page.waitForTimeout(600);

  const order = () =>
    page
      .locator('[data-note-id] [data-card-open]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(await order()).toEqual(['Alpha', 'Beta']);

  await page.reload();
  await expect(cardByTitle(page, 'Alpha')).toBeVisible();
  expect(await order()).toEqual(['Alpha', 'Beta']);
});

test('a mouse click does not move the roving stop or leave a focus ring; the keyboard does', async ({
  context,
  page,
}) => {
  await enableExtras(context);
  await page.reload();
  await composeNote(page, { title: 'Click one', body: '1' });
  await composeNote(page, { title: 'Click two', body: '2' });
  const stops = page.locator('[data-note-id] [data-card-open][tabindex="0"]');
  await expect(stops).toHaveAttribute('aria-label', 'Click two');

  // Open and close the older note with the mouse.
  await openNoteCard(page, 'Click one');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // The stop stayed where it was, and the clicked card wears no ring.
  await expect(stops).toHaveCount(1);
  await expect(stops).toHaveAttribute('aria-label', 'Click two');
  await expect(cardByTitle(page, 'Click one')).not.toHaveCSS('box-shadow', /rgb/);

  // Keyboard focus does adopt the stop, and shows it as Keep does: the card
  // shows its select mark and toolbar, no ring.
  await page.evaluate('document.activeElement && document.activeElement.blur()');
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(cardByTitle(page, 'Click one')).toBeFocused();
  await expect(stops).toHaveAttribute('aria-label', 'Click one');
  await expect(cardByTitle(page, 'Click one')).not.toHaveCSS('box-shadow', /rgb/);
  await page.mouse.move(5, 5);
  await expect(
    cardRootByTitle(page, 'Click one').getByRole('button', { name: 'Select note' }),
  ).toHaveCSS('opacity', '1');
});
