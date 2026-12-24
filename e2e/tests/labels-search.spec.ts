import type { Locator } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  seedNote,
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
  // The new row pushes "Done" down: it has to be there before the click.
  await expect(page.getByRole('textbox', { name: 'Enter label name' })).toHaveValue('Projects');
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

test('LAB-06: in the label panel Enter takes the match, the arrows walk, a new label stays on top', async ({
  context,
  page,
}) => {
  for (const name of ['Travel', 'Trips', 'Home']) {
    await context.request.post('/api/labels', { data: { name } });
  }
  await page.reload();
  await composeNote(page, { title: 'Packing', body: 'body' });
  const root = cardRootByTitle(page, 'Packing');
  const chip = (name: string) => root.getByRole('button', { name, exact: true });
  await root.hover();
  await root.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Add label' }).click();

  const field = page.getByRole('textbox', { name: 'Enter label name' });
  await expect(field).toBeFocused();
  await page.keyboard.type('tr');
  await page.keyboard.press('Enter');
  await expect(chip('Travel')).toBeVisible();
  await expect(chip('tr')).toHaveCount(0);

  // Travel, Trips, then the row that makes a label.
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('checkbox', { name: 'Trips' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(chip('tr')).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
  await expect(page.getByRole('checkbox')).toHaveCount(4);
  await expect(page.getByRole('checkbox').first()).toHaveAccessibleName('tr');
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

  // The × lets go of the words and the color, then goes home (SRCH-14).
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page).toHaveURL(/\/#search$/);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page).toHaveURL(/\/#home$/);

  // Esc from inside the field goes there at once (Keep).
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
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/#home$/);
  await expect(cardRootByTitle(page, 'Banana bread').locator('mark.search-match')).toHaveCount(0);
});

test('search operators filter the corpus and become removable chips', async ({ context, page }) => {
  // The query language, its chips and its help are an extra: Keep takes words.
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

test('without the extras an operator is a word like any other, and a tile names itself in the box', async ({
  page,
}) => {
  await composeNote(page, { title: 'How to search', body: 'type is:pinned in the box' });
  await composeNote(page, { title: 'Pinned one', body: 'nothing else' });
  await cardRootByTitle(page, 'Pinned one').hover();
  await cardRootByTitle(page, 'Pinned one')
    .getByRole('button', { name: 'Pin', exact: true })
    .click();

  const box = page.getByRole('textbox', { name: 'Search' });
  await box.fill('is:pinned');
  await expect(cardByTitle(page, 'How to search')).toBeVisible();
  await expect(cardByTitle(page, 'Pinned one')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^×/ })).toHaveCount(0);

  await box.press('Escape');
  await cardRootByTitle(page, 'How to search').hover();
  await cardRootByTitle(page, 'How to search')
    .getByRole('button', { name: 'Background options' })
    .click();
  await page.getByRole('radio', { name: 'Mint' }).click();
  await page.keyboard.press('Escape');
  await box.click();
  await page.getByRole('button', { name: 'Mint', exact: true }).click();
  await expect(cardByTitle(page, 'How to search')).toBeVisible();
  await expect(cardByTitle(page, 'Pinned one')).toHaveCount(0);
  await expect(box).toHaveAttribute('placeholder', 'Search within "Mint"');
  await expect(page.getByRole('button', { name: /^×/ })).toHaveCount(0);
});

test('renaming a label to a name that is taken merges the two', async ({ context, page }) => {
  const make = async (name: string) =>
    (await (await context.request.post('/api/labels', { data: { name } })).json()) as {
      id: string;
    };
  const [trips, travel] = [await make('Trips'), await make('Travel')];
  const seed = async (title: string, labels: { id: string }[]) => {
    const res = await context.request.post('/api/notes', { data: { type: 'text', title } });
    const note = (await res.json()) as { id: string };
    for (const { id } of labels) await context.request.put(`/api/notes/${note.id}/labels/${id}`);
  };
  await seed('Lisbon', [trips]);
  await seed('Porto', [trips, travel]);
  await page.goto('/#label/Trips');
  await page.reload();
  await expect(cardByTitle(page, 'Lisbon')).toBeVisible();

  await page.getByRole('button', { name: 'Edit labels' }).click();
  const dialog = page.getByRole('dialog');
  const name = dialog.getByRole('textbox', { name: 'Enter label name' }).last();
  await expect(name).toHaveValue('Trips');
  await name.fill('travel');
  await name.press('Enter');
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText('Merge the "Trips" label with the "Travel" label?');
  await question.getByRole('button', { name: 'Merge' }).click();
  await expect(page.getByTestId('dialog-announcer')).toHaveText('Label Trips merged into Travel.');
  await dialog.getByRole('button', { name: 'Done' }).click();

  // The view was the merged label's: it goes on as the other one, with both notes.
  await expect(page).toHaveURL(/\/#label\/Travel$/);
  await expect(cardByTitle(page, 'Lisbon')).toBeVisible();
  await expect(cardByTitle(page, 'Porto')).toBeVisible();
  await expect(
    cardRootByTitle(page, 'Porto').getByRole('button', { name: 'Travel', exact: true }),
  ).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Trips' })).toHaveCount(0);
});

test('the view of a label follows its name, and says so when the label is gone', async ({
  context,
  page,
}) => {
  const res = await context.request.post('/api/labels', { data: { name: 'Trips' } });
  const { id } = (await res.json()) as { id: string };
  await page.goto('/#label/Trips');
  await page.reload();
  await expect(page.getByText('No notes with this label yet')).toBeVisible();

  // Renamed on another device.
  await context.request.patch(`/api/labels/${id}`, { data: { name: 'Travel' } });
  await expect(page).toHaveURL(/\/#label\/Travel$/);

  // Deleted there.
  await context.request.delete(`/api/labels/${id}`);
  await expect(page).toHaveURL(/\/#home$/);
  const snackbar = page.locator('[data-snackbars] output');
  await expect(snackbar).toHaveText('Travel label does not exist');

  // An address that never led to one.
  await page.goto('/#label/Nowhere');
  await expect(page).toHaveURL(/\/#home$/);
  await expect(snackbar.first()).toHaveText('Nowhere label does not exist');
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
    // A list: the screen offers its tiles from the second one on.
    await seedNote(context, { type: 'list', title: 'Only mine', items: [{ text: 'milk' }] });
    const invite = await context.request.post(`/api/notes/${shared.id}/collaborators`, {
      data: { email: friendEmail },
    });
    expect(invite.ok()).toBeTruthy();

    await page.goto('/search');
    // Keep's tile has the first name alone.
    const tile = page.getByRole('button', { name: 'Pat', exact: true });
    await expect(tile).toBeVisible();
    await tile.click();
    await expect(page).toHaveURL(/#search\/collaborator%253D/);
    await expect(cardByTitle(page, 'Shared with Pat')).toBeVisible();
    await expect(cardByTitle(page, 'Only mine')).toHaveCount(0);

    // The box says who it is, by the address, and its × clears the filter.
    const box = page.getByRole('textbox', { name: 'Search', exact: true });
    await expect(box).toHaveAttribute('placeholder', `Search within "${friendEmail}"`);
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(page).not.toHaveURL(/collaborator/);
  } finally {
    await friendContext.close();
  }
});

test('SRCH-01, SRCH-03: the filters wait for two tiles, and come back when nothing is found', async ({
  context,
  page,
}) => {
  // Words of no "thing" (milk is food, and would be a second tile).
  await seedNote(context, { type: 'list', title: 'A list', items: [{ text: 'one' }] });
  await page.goto('/');
  const field = page.getByRole('textbox', { name: 'Search' });
  await field.click();
  await field.fill('zzz');
  const nothing = page.getByText('No matching results.');
  await expect(nothing).toBeVisible();
  // One kind of note and no label: there is nothing to choose from.
  const types = page.getByRole('region', { name: 'Types' });
  await expect(types).toHaveCount(0);

  await seedNote(context, { title: 'Read later', bodyHtml: '<p>https://example.com</p>' });
  await expect(types).toBeVisible();
  // The words stand 40px under the header and the first card 60px below them.
  const top = async (locator: Locator) => (await locator.boundingBox())?.y;
  await expect.poll(() => top(nothing)).toBe(104);
  await expect.poll(() => top(types)).toBe(164);

  // A tile starts a search of its own: the words are gone.
  await types.getByRole('button', { name: 'Lists' }).click();
  await expect(cardByTitle(page, 'A list')).toBeVisible();
  await expect(field).toHaveValue('');
  await expect(cardByTitle(page, 'Read later')).toHaveCount(0);
});

test('PAGE-03, SRCH-02: a section has its caption only where Keep gives it one', async ({
  context,
  page,
}) => {
  const made = await context.request.post('/api/labels', { data: { name: 'Trips' } });
  const label = ((await made.json()) as { id: string }).id;
  const state = (id: string, data: object) =>
    context.request.patch(`/api/notes/${id}/state`, { data });
  const inTrips = async (title: string) => {
    const id = await seedNote(context, { title });
    await context.request.put(`/api/notes/${id}/labels/${label}`);
    return id;
  };
  const archived = await inTrips('Kyoto in the archive');
  await state(archived, { archived: true });

  const captions = page.getByRole('main').getByRole('heading', { level: 2 });
  const top = async (title: string) => (await cardRootByTitle(page, title).boundingBox())?.y;

  // Archived notes alone: a label's page says what they are, the results do not.
  await page.goto('/#label/Trips');
  await page.reload();
  await expect(captions).toHaveText(['Archive']);
  await page.goto('/#search/text%253DKyoto');
  await expect(cardByTitle(page, 'Kyoto in the archive')).toBeVisible();
  await expect(captions).toHaveCount(0);
  await expect.poll(() => top('Kyoto in the archive')).toBe(80);

  // With others before them, both do; the others have none while nothing is pinned.
  const other = await inTrips('Kyoto on the board');
  await expect(captions).toHaveText(['Archive']);
  await page.goto('/#label/Trips');
  await expect(captions).toHaveText(['Archive']);
  await expect.poll(() => top('Kyoto on the board')).toBe(174);
  await state(other, { pinned: true });
  await expect(captions).toHaveText(['Pinned', 'Archive']);
  await inTrips('Nara on the board');
  await expect(captions).toHaveText(['Pinned', 'Others', 'Archive']);
});
