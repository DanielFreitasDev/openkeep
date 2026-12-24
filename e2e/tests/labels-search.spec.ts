import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('label lifecycle: create in Edit labels, appears in sidebar, assign via picker, chip navigates', async ({
  page,
}) => {
  // Create a label through the Edit labels modal.
  await page.getByRole('button', { name: 'Edit labels' }).click();
  await page.getByRole('textbox', { name: 'Create new label' }).fill('Projects');
  await page.getByRole('textbox', { name: 'Create new label' }).press('Enter');
  await page.getByRole('button', { name: 'Done' }).click();

  await expect(page.getByRole('link', { name: 'Projects' })).toBeVisible();

  // Assign it to a note via the card more menu.
  await composeNote(page, { title: 'Labeled note', body: 'has a label' });
  await cardRootByTitle(page, 'Labeled note').hover();
  await cardRootByTitle(page, 'Labeled note')
    .getByRole('button', { name: 'More', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Add label' }).click();
  await page.getByRole('checkbox', { name: 'Projects' }).check();
  await page.keyboard.press('Escape');

  // Chip on the card → label route shows the note.
  await expect(
    cardRootByTitle(page, 'Labeled note').getByRole('button', { name: 'Projects' }),
  ).toBeVisible();
  await cardRootByTitle(page, 'Labeled note').getByRole('button', { name: 'Projects' }).click();
  await expect(page).toHaveURL(/\/#label\/Projects$/);
  await expect(cardByTitle(page, 'Labeled note')).toBeVisible();
});

test('rename and delete labels update sidebar and chips', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit labels' }).click();
  const createBox = page.getByRole('textbox', { name: 'Create new label' });
  await createBox.fill('Old name');
  await createBox.press('Enter');

  // Rename inline.
  const row = page.getByRole('textbox', { name: 'Enter label name' });
  await row.click();
  await row.fill('New name');
  await row.press('Enter');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('link', { name: 'New name' })).toBeVisible();

  // Delete: Keep asks first, and the notes stay.
  await page.getByRole('button', { name: 'Edit labels' }).click();
  await page.getByRole('button', { name: 'Delete label' }).click();
  await expect(
    page.getByText(
      'We’ll delete this label and remove it from all of your OpenKeep notes. Your notes won’t be deleted.',
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('link', { name: 'New name' })).toHaveCount(0);
});

test('search: live text, color filter, archive grouping, no-results', async ({ page }) => {
  await composeNote(page, { title: 'Banana bread', body: 'recipe with cinnamon' });
  await composeNote(page, { title: 'Coral colored', body: 'paint sample' });
  await composeNote(page, { title: 'Old archived', body: 'banana history' });

  // Color the second note.
  await cardRootByTitle(page, 'Coral colored').hover();
  await cardRootByTitle(page, 'Coral colored')
    .getByRole('button', { name: 'Background options' })
    .click();
  await page.getByRole('radio', { name: 'Coral' }).click();
  await page.keyboard.press('Escape');

  // Archive the third.
  await cardRootByTitle(page, 'Old archived').hover();
  await cardRootByTitle(page, 'Old archived')
    .getByRole('button', { name: 'Archive', exact: true })
    .click();

  // Focus search → Keep's filter cards, offering only what the notes carry:
  // a coral note among default ones, and no lists, links or pictures.
  await page.getByRole('textbox', { name: 'Search' }).click();
  await expect(page).toHaveURL(/\/#search/);
  await expect(page.getByRole('region', { name: 'Colors' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Types' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sand', exact: true })).toHaveCount(0);

  // Live text search with accent-insensitive match + ARCHIVE grouping.
  await page.getByRole('textbox', { name: 'Search' }).fill('banâna');
  await expect(cardByTitle(page, 'Banana bread')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Archive' })).toBeVisible();
  await expect(cardByTitle(page, 'Old archived')).toBeVisible();
  await expect(cardByTitle(page, 'Coral colored')).toHaveCount(0);

  // Combine with color filter → no banana+coral notes.
  await page.getByRole('textbox', { name: 'Search' }).fill('');
  await page.getByRole('button', { name: 'Coral', exact: true }).click();
  await expect(cardByTitle(page, 'Coral colored')).toBeVisible();
  await page.getByRole('textbox', { name: 'Search' }).fill('banana');
  await expect(page.getByText('No matching results.')).toBeVisible();

  // Clear search returns home.
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page).toHaveURL(/\/#home$/);

  // So does Esc from inside the field (Keep).
  await page.getByRole('textbox', { name: 'Search' }).click();
  await page.getByRole('textbox', { name: 'Search' }).fill('banana');
  await expect(page).toHaveURL(/\/#search/);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/#home$/);
});

test('search marks the matched words on the result cards', async ({ page }) => {
  await composeNote(page, { title: 'Banana bread', body: 'recipe with banana and cinnamon' });

  await page.getByRole('textbox', { name: 'Search' }).fill('banâna');
  const card = cardRootByTitle(page, 'Banana bread');
  await expect(card).toBeVisible();

  // Title and body, accent-insensitively, and only the word that matched.
  const marks = card.locator('mark.search-match');
  await expect(marks).toHaveText(['Banana', 'banana']);

  // A word the search never matched stays unmarked, and so does the board.
  await page.getByRole('textbox', { name: 'Search' }).fill('cinnamon');
  await expect(card.locator('mark.search-match')).toHaveText(['cinnamon']);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page).toHaveURL(/\/#home$/);
  await expect(cardRootByTitle(page, 'Banana bread').locator('mark.search-match')).toHaveCount(0);
});

test('search operators filter the corpus and become removable chips', async ({ context, page }) => {
  // The operators work for everyone; their help on the idle screen is an extra.
  await enableExtras(context);
  await page.reload();
  await page.getByRole('button', { name: 'Edit labels' }).click();
  await page.getByRole('textbox', { name: 'Create new label' }).fill('Work');
  await page.getByRole('textbox', { name: 'Create new label' }).press('Enter');
  await page.getByRole('button', { name: 'Done' }).click();

  await composeNote(page, { title: 'Alpha pinned', body: 'shared word' });
  await composeNote(page, { title: 'Alpha plain', body: 'shared word' });

  // Pin the first and label it.
  await cardRootByTitle(page, 'Alpha pinned').hover();
  await cardRootByTitle(page, 'Alpha pinned')
    .getByRole('button', { name: 'Pin', exact: true })
    .click();
  await cardRootByTitle(page, 'Alpha pinned').hover();
  await cardRootByTitle(page, 'Alpha pinned')
    .getByRole('button', { name: 'More', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Add label' }).click();
  await page.getByRole('checkbox', { name: 'Work' }).check();
  await page.keyboard.press('Escape');

  const box = page.getByRole('textbox', { name: 'Search' });

  // The operator help is on the idle search screen.
  await box.click();
  await expect(page.getByText('Search operators')).toBeVisible();

  await box.fill('shared is:pinned');
  await expect(cardByTitle(page, 'Alpha pinned')).toBeVisible();
  await expect(cardByTitle(page, 'Alpha plain')).toHaveCount(0);

  // The negative form of the same flag, and a label operator.
  await box.fill('shared is:unpinned');
  await expect(cardByTitle(page, 'Alpha plain')).toBeVisible();
  await expect(cardByTitle(page, 'Alpha pinned')).toHaveCount(0);
  await box.fill('shared label:work');
  await expect(cardByTitle(page, 'Alpha pinned')).toBeVisible();
  await expect(cardByTitle(page, 'Alpha plain')).toHaveCount(0);

  // Excluding a word the other note carries.
  await box.fill('shared -pinned');
  await expect(cardByTitle(page, 'Alpha plain')).toBeVisible();
  await expect(cardByTitle(page, 'Alpha pinned')).toHaveCount(0);

  // The chip's × rewrites the query itself — box and chips are one state.
  await box.fill('shared label:work');
  await expect(page.getByText('Label: work')).toBeVisible();
  await page.getByRole('button', { name: '× Label: work' }).click();
  await expect(box).toHaveValue('shared');
  await expect(cardByTitle(page, 'Alpha plain')).toBeVisible();
});

test('# in the note body lists the labels under the word, and picking one puts it on the note', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Edit labels' }).click();
  await page.getByRole('textbox', { name: 'Create new label' }).fill('Hash');
  await page.getByRole('textbox', { name: 'Create new label' }).press('Enter');
  await page.getByRole('button', { name: 'Done' }).click();

  await composeNote(page, { title: 'Hashtag note', body: 'text' });
  await cardByTitle(page, 'Hashtag note').click();
  const dialog = await settledEditor(page);
  await dialog.locator('.tiptap').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' #h');
  // Nothing is chosen at first (Enter would still be a new line): ArrowDown is.
  const option = page.getByRole('option', { name: 'Label, Hash', exact: true });
  await expect(option).toBeVisible();
  await expect(option).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('ArrowDown');
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(dialog.locator('.tiptap')).toHaveText('text #Hash');
  await expect(option).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Hash', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    cardRootByTitle(page, 'Hashtag note').getByRole('button', { name: 'Hash', exact: true }),
  ).toBeVisible();
});

test('labels carry a colour and an emoji, and the manual order is draggable', async ({
  context,
  page,
}) => {
  // Colours, emoji and a manual order are OpenKeep extras.
  await enableExtras(context);
  await page.reload();
  await page.getByRole('button', { name: 'Edit labels' }).click();
  const createBox = page.getByRole('textbox', { name: 'Create new label' });
  for (const name of ['Zebra', 'Apple']) {
    await createBox.fill(name);
    await createBox.press('Enter');
  }

  // Creation order, not alphabetical — the manual order starts as "as typed".
  const rows = page.getByTestId('label-row');
  const names = () =>
    rows
      .locator('input[type="text"]')
      .evaluateAll((els) => els.map((e) => (e as unknown as { value: string }).value));
  await expect(rows).toHaveCount(2);
  expect(await names()).toEqual(['Zebra', 'Apple']);

  // Colour + emoji for the first one.
  await page.getByRole('button', { name: 'Colour and emoji for Zebra' }).click();
  await page.getByRole('button', { name: 'Mint', exact: true }).click();
  await page.getByRole('button', { name: '⭐', exact: true }).click();
  await page.keyboard.press('Escape');

  // Arrow keys on the drag handle reorder (same path the drag commits).
  await page.getByRole('button', { name: 'Reorder Apple' }).focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(names).toEqual(['Apple', 'Zebra']);

  await page.getByRole('button', { name: 'Done' }).click();

  // The sidebar shows the emoji — decorative, so it is aria-hidden and the
  // link is still named after the label alone.
  const zebra = page.getByRole('link', { name: 'Zebra', exact: true });
  await expect(zebra).toContainText('⭐');

  // The sidebar follows the manual order, and it survives a reload: the
  // position is stored, not local state.
  const sidebarOrder = () =>
    page
      .getByRole('navigation')
      .getByRole('link')
      .filter({ hasText: /Apple|Zebra/ })
      .allInnerTexts()
      .then((texts) => texts.map((x) => x.replace(/\s+/g, '')));
  await expect.poll(sidebarOrder).toEqual(['Apple', '⭐Zebra']);
  await page.reload();
  await expect(zebra).toContainText('⭐');
  await expect.poll(sidebarOrder).toEqual(['Apple', '⭐Zebra']);
});

test('sub-labels: nest in the dialog, collapse in the sidebar, parent shows the child notes', async ({
  context,
  page,
}) => {
  // Sub-labels are an OpenKeep extra.
  await enableExtras(context);
  await page.reload();
  await page.getByRole('button', { name: 'Edit labels' }).click();
  const createBox = page.getByRole('textbox', { name: 'Create new label' });
  for (const name of ['Work', 'Clients']) {
    await createBox.fill(name);
    await createBox.press('Enter');
  }

  // File "Clients" under the row above it — the accessible path to nesting,
  // and the same mutation the drag commits.
  const rows = page.getByTestId('label-row');
  await rows.filter({ hasText: '' }).nth(1).hover();
  await page.getByRole('button', { name: 'Nest Clients under Work' }).click();
  await expect(page.locator('[data-label-path="Work/Clients"]')).toHaveAttribute('data-depth', '1');
  await page.getByRole('button', { name: 'Done' }).click();

  // Both are in the sidebar; only the child's link carries the nested path.
  await expect(page.getByRole('link', { name: 'Work', exact: true })).toHaveAttribute(
    'href',
    '/#label/Work',
  );
  await expect(page.getByRole('link', { name: 'Clients', exact: true })).toHaveAttribute(
    'href',
    '/#label/Work/Clients',
  );

  // Collapsing hides the subtree and survives a reload (it is persisted).
  await page.getByRole('button', { name: 'Hide sub-labels of Work' }).click();
  await expect(page.getByRole('link', { name: 'Clients', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Clients', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show sub-labels of Work' }).click();
  await expect(page.getByRole('link', { name: 'Clients', exact: true })).toBeVisible();

  // A note filed under the child…
  await composeNote(page, { title: 'ACME contract', body: 'signed' });
  await cardRootByTitle(page, 'ACME contract').hover();
  await cardRootByTitle(page, 'ACME contract')
    .getByRole('button', { name: 'More', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Add label' }).click();
  await page.getByRole('checkbox', { name: 'Clients' }).check();
  await page.keyboard.press('Escape');

  // …shows up under the parent too: a folder answers for its contents.
  await page.getByRole('link', { name: 'Work', exact: true }).click();
  await expect(page).toHaveURL(/\/#label\/Work$/);
  await expect(cardByTitle(page, 'ACME contract')).toBeVisible();

  // And the child view shows only its own.
  await page.getByRole('link', { name: 'Clients', exact: true }).click();
  await expect(page).toHaveURL(/\/#label\/Work\/Clients$/);
  await expect(cardByTitle(page, 'ACME contract')).toBeVisible();
});

test("a label's page composes notes that wear the label, and keeps its archived notes", async ({
  context,
  page,
}) => {
  const created = await context.request.post('/api/labels', { data: { name: 'Trips' } });
  expect(created.ok()).toBeTruthy();
  await page.goto('/label/Trips');
  await expect(page.getByText('No notes with this label yet')).toBeVisible();

  // Written here, the note wears the label (Keep).
  await composeNote(page, { title: 'Lisbon', body: 'pastéis' });
  await expect(cardByTitle(page, 'Lisbon')).toBeVisible();

  // Archived, it stays on the label's page under "Archived".
  await cardRootByTitle(page, 'Lisbon').hover();
  await cardRootByTitle(page, 'Lisbon')
    .getByRole('button', { name: 'Archive', exact: true })
    .click();
  await composeNote(page, { title: 'Porto', body: 'francesinha' });
  await expect(page.getByRole('heading', { name: 'Archive', exact: true })).toBeVisible();
  await expect(cardByTitle(page, 'Lisbon')).toBeVisible();
  await expect(cardByTitle(page, 'Porto')).toBeVisible();
});

test("the search screen is Keep's: the drawer stays where you searched from", async ({ page }) => {
  await composeNote(page, { title: 'Plain', body: 'words' });
  const box = page.getByRole('textbox', { name: 'Search' });

  // From the board, Notes stays lit; the view toggle waits for results.
  await box.click();
  await expect(page).toHaveURL(/\/#search/);
  const notes = page.getByRole('navigation').getByRole('link', { name: 'Notes' });
  await expect(notes).toHaveAttribute('data-selected', 'true');
  await expect(page.getByRole('button', { name: 'List view' })).toHaveCount(0);
  await box.fill('words');
  await expect(cardByTitle(page, 'Plain')).toBeVisible();
  await expect(page.getByRole('button', { name: 'List view' })).toBeVisible();

  // From the archive, the archive stays lit.
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Archive' }).click();
  await box.click();
  await expect(page).toHaveURL(/\/#search/);
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Archive' })).toHaveAttribute(
    'data-selected',
    'true',
  );
  await expect(notes).not.toHaveAttribute('data-selected', 'true');
});

test('the People tile filters to the notes shared with that person', async ({
  browser,
  context,
  page,
}) => {
  const friendContext = await browser.newContext({ locale: 'en-US' });
  try {
    const friendEmail = await signUpFreshUser(friendContext, 'Pat Friend');
    const create = async (title: string) => {
      const res = await context.request.post('/api/notes', { data: { title, bodyHtml: '' } });
      expect(res.ok()).toBeTruthy();
      return (await res.json()) as { id: string };
    };
    const shared = await create('Shared with Pat');
    await create('Only mine');
    const invite = await context.request.post(`/api/notes/${shared.id}/collaborators`, {
      data: { email: friendEmail },
    });
    expect(invite.ok()).toBeTruthy();

    await page.goto('/search');
    const tile = page.getByRole('button', { name: 'Pat Friend', exact: true });
    await expect(tile).toBeVisible();
    await tile.click();
    await expect(page).toHaveURL(/#search\/collaborator%253D/);
    await expect(cardByTitle(page, 'Shared with Pat')).toBeVisible();
    await expect(cardByTitle(page, 'Only mine')).toHaveCount(0);

    // The chip clears the filter.
    await page.getByRole('button', { name: '× Pat Friend' }).click();
    await expect(page).not.toHaveURL(/collaborator/);
  } finally {
    await friendContext.close();
  }
});
