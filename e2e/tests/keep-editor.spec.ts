import type { Browser, Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  enableExtras,
  noteOnServer,
  openNoteCard,
  seedNote,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';

/**
 * Writing in a note as on keep.google.com, from its title to its list, the
 * composer's own menu and the places where a note's buttons open what they
 * open: measured there, and read in its script, on 2026-12-22 and 2026-12-23
 * (the MATRIX rows are in the titles).
 */

test.use({ viewport: { width: 1440, height: 900 } });

const TITLE = { name: 'Title', exact: true } as const;
const snackbars = (page: Page) => page.locator('[data-snackbars]');
const items = (where: Locator) => where.locator('.list-item-text');

/** The words of an address go nowhere in these tests. */
const SITE = 'https://site.example/';

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('no box');
  return box;
}

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await context.route(`${SITE}**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Site</title>' }),
  );
  await page.route('**/api/link-previews*', (route) => route.abort());
});

test('TITLE-01: a long title wraps; Enter at its end goes on to the text, and breaks the line elsewhere', async ({
  context,
  page,
}) => {
  const id = await seedNote(context, { title: 'Short', bodyHtml: '<p>text</p>' });
  await page.goto('/');
  await openNoteCard(page, 'Short');
  const dialog = await settledEditor(page);
  const title = dialog.getByRole('textbox', TITLE);
  const line = (await boxOf(title)).height;
  await title.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' words that go on and on until the title has no room for them');
  await expect.poll(async () => (await boxOf(title)).height).toBe(line + 24);

  await page.keyboard.press('Enter');
  await page.keyboard.type('The ');
  await expect(dialog.locator('.tiptap')).toHaveText('The text');

  await title.click({ position: { x: 20, y: line - 8 } });
  await page.keyboard.press('Control+Home');
  for (const _ of 'Short') await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(title).toHaveValue(/^Short\n words that/);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => noteOnServer(context, id)).toBe('text | <p>The text</p>');
});

test('COMP-07: the composer’s list ticks, nests and takes it all back; blank rows stay', async ({
  context,
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New list' }).click();
  const composer = page.locator('main');
  const rows = items(composer);
  await expect(rows.first()).toBeFocused();
  for (const word of ['milk', 'whole', '', 'bread']) {
    if (word !== 'milk') await page.keyboard.press('Enter');
    if (word) await page.keyboard.type(word);
  }
  await expect(rows).toHaveText(['milk', 'whole', '', 'bread']);

  await rows.nth(1).click();
  await page.keyboard.press('Control+]');
  await expect(composer.locator('[data-indent]').nth(1)).toHaveAttribute('data-indent', '1');
  await composer.getByRole('checkbox', { name: 'milk' }).click();
  await expect(composer.getByText('2 Completed items')).toBeVisible();
  await composer.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(composer.getByText('2 Completed items')).toHaveCount(0);
  await expect(rows).toHaveText(['milk', 'whole', '', 'bread']);

  await composer.getByRole('button', { name: 'Close', exact: true }).click();
  const card = page.locator('[data-note-id]');
  await expect(card).toHaveCount(1);
  const id = (await card.getAttribute('data-note-id')) ?? '';
  // `noteOnServer` leaves the blank row out of its line; it is counted here.
  await expect.poll(() => noteOnServer(context, id)).toBe('list | milk | >whole | bread');
  const { items: kept } = (await (await context.request.get(`/api/notes/${id}`)).json()) as {
    items: unknown[];
  };
  expect(kept).toHaveLength(4);
});

test('COMP-06: a copy of the draft leaves it open; deleting it goes through the Trash, with Undo', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Take a note…').click();
  const body = page.getByRole('textbox', { name: 'Take a note…' });
  await body.fill('a draft');
  const more = page.locator('main').getByRole('button', { name: 'More', exact: true }).first();
  const cards = page.locator('[data-note-id]');

  await more.click();
  await page.getByRole('menuitem', { name: 'Make a copy' }).click();
  await expect(snackbars(page).getByText('Note created', { exact: true })).toBeVisible();
  await expect(cards).toHaveCount(1);
  await expect(body).toHaveText('a draft');
  await snackbars(page).getByRole('button', { name: 'Undo' }).click();
  await expect(cards).toHaveCount(0);
  await expect(body).toHaveText('a draft');

  await more.click();
  await page.getByRole('menuitem', { name: 'Delete note' }).click();
  await expect(snackbars(page).getByText('Note trashed', { exact: true })).toBeVisible();
  // The composer has closed: the closed one is a text box of the same name.
  await expect(
    page.locator('main').getByRole('button', { name: 'Close', exact: true }),
  ).toHaveCount(0);
  await expect(cards).toHaveCount(0);
  await snackbars(page).getByRole('button', { name: 'Undo' }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.getByText('a draft')).toBeVisible();
});

test('LIST-06: the completed items fold on the card and in the note alike, and can still be written in', async ({
  context,
  page,
}) => {
  const id = await seedNote(context, {
    type: 'list',
    title: 'Fold',
    items: [{ text: 'open' }, { text: 'done', checked: true }],
  });
  await page.goto('/');
  const card = cardRootByTitle(page, 'Fold');
  const dialog = page.getByRole('dialog');
  const toggle = (where: Locator) => where.getByRole('button', { name: '1 Completed item' });
  const folded = page.waitForResponse(
    (r) => r.request().method() !== 'GET' && r.url().includes(`/api/notes/${id}`),
  );
  await toggle(card).click();
  await expect(card.getByText('done')).toHaveCount(0);
  expect((await folded).ok()).toBeTruthy();
  await expect(dialog).toHaveCount(0);

  await page.reload();
  await expect(toggle(card)).toHaveAttribute('aria-expanded', 'false');
  await openNoteCard(page, 'Fold');
  await settledEditor(page);
  await expect(items(dialog)).toHaveText(['open']);
  await toggle(dialog).click();
  await expect(items(dialog)).toHaveText(['open', 'done']);

  await items(dialog).nth(1).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' twice');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(card.getByText('done twice')).toBeVisible();
  await expect.poll(() => noteOnServer(context, id)).toBe('list | open | *done twice');
});

test('LIST-07: a ticked item is offered back to the one being typed', async ({ context, page }) => {
  const id = await seedNote(context, {
    type: 'list',
    title: 'Again',
    items: [{ text: 'bread' }, { text: 'milk', checked: true }, { text: 'mint', checked: true }],
  });
  await page.goto('/');
  await openNoteCard(page, 'Again');
  const dialog = await settledEditor(page);
  await items(dialog).first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('mi');
  const menu = page.getByRole('listbox', { name: 'Checked Item' });
  await expect(menu.getByRole('option')).toHaveText(['milk', 'mint']);
  // Nothing is picked until a key or the pointer picks it.
  await expect(menu.getByRole('option', { selected: true })).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  // The caret goes on after a space, as on Keep.
  await expect.poll(() => noteOnServer(context, id)).toBe('list | bread | milk  | *mint');
});

test('LIST-05: lines pasted into an item become items, in one step', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const id = await seedNote(context, { type: 'list', title: 'Paste', items: [{ text: 'ab' }] });
  await page.goto('/');
  await openNoteCard(page, 'Paste');
  const dialog = await settledEditor(page);
  await items(dialog).first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.evaluate(`navigator.clipboard.writeText('1\\n2\\n3')`);
  await page.keyboard.press('Control+V');
  await expect(items(dialog)).toHaveText(['a1', '2', '3b']);
  await expect.poll(() => noteOnServer(context, id)).toBe('list | a1 | 2 | 3b');
  await page.keyboard.press('Control+Z');
  await expect(items(dialog)).toHaveText(['ab']);
  await expect.poll(() => noteOnServer(context, id)).toBe('list | ab');
});

test('LIM-01: the title counts its last hundred characters down, while the caret is in it', async ({
  context,
  page,
}) => {
  await seedNote(context, { title: 'a'.repeat(950), bodyHtml: '<p>text</p>' });
  await page.goto('/');
  await page.locator('[data-card-open]').click({ position: { x: 40, y: 24 } });
  const dialog = await settledEditor(page);
  const title = dialog.getByRole('textbox', TITLE);
  await title.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('b');
  const notice = snackbars(page).locator('output').filter({ hasText: 'left' });
  await expect(notice).toContainText('48 characters left');
  // It stays for as long as it is true: there is no × to send it away.
  await expect(notice.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
  await page.keyboard.insertText('c'.repeat(60));
  await expect(notice).toContainText('0 characters left');
  expect((await title.inputValue()).length).toBe(999);
  await dialog.locator('.tiptap').click();
  await expect(notice).toHaveCount(0);
  await title.focus();
  await expect(notice).toContainText('0 characters left');
});

test('OPEN-03: a click on the words of a note in the Trash says why nothing happens', async ({
  context,
  page,
}) => {
  const id = await seedNote(context, { title: 'Thrown', bodyHtml: '<p>away</p>' });
  await context.request.post(`/api/notes/${id}/trash`);
  await page.goto('/#trash');
  await openNoteCard(page, 'Thrown');
  const dialog = await settledEditor(page);
  await expect(dialog.getByRole('button', { name: 'Pin', exact: true })).toHaveCount(0);
  await dialog.getByText('away').click();
  await expect(snackbars(page).getByText('Can’t edit in Trash', { exact: true })).toBeVisible();
  await snackbars(page).getByRole('button', { name: 'Restore' }).click();
  await expect(cardByTitle(page, 'Thrown')).toHaveCount(0);
  await page.goto('/#home');
  await expect(cardByTitle(page, 'Thrown')).toBeVisible();
});

test('LINK-01: an address in an open note shows "Open link" under it, and one on a card opens', async ({
  context,
  page,
}) => {
  await seedNote(context, { title: 'Links', bodyHtml: `<p>see ${SITE} today</p>` });
  await page.goto('/');
  const tab = context.waitForEvent('page');
  await cardRootByTitle(page, 'Links').getByRole('link', { name: SITE }).click();
  const opened = await tab;
  await expect.poll(() => opened.url()).toBe(SITE);
  await opened.close();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await openNoteCard(page, 'Links');
  const dialog = await settledEditor(page);
  const bubble = page.locator('[data-link-bubble]');
  await expect(bubble).toHaveCount(0);
  // The click only puts the caret there.
  await dialog.locator('.tiptap').getByText(SITE).click({ force: true });
  await expect(bubble).toHaveText('Open link');
  expect(context.pages()).toHaveLength(1);
  await page.keyboard.press('Tab');
  await expect(bubble.getByRole('link')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.locator('.tiptap')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(bubble).toHaveCount(0);
  await expect(dialog).toBeVisible();
});

test('FMT-01: there is nothing to format in the title', async ({ context, page }) => {
  await seedNote(context, { title: 'Format', bodyHtml: '<p>text</p>' });
  await page.goto('/');
  await openNoteCard(page, 'Format');
  const dialog = await settledEditor(page);
  const button = dialog.getByRole('button', { name: 'Formatting options' });
  await dialog.locator('.tiptap').click();
  await expect(button).toBeEnabled();
  await dialog.getByRole('textbox', TITLE).click();
  await expect(button).toBeDisabled();
  await dialog.locator('.tiptap').click();
  await expect(button).toBeEnabled();
});

test('FMT-01: the composer makes room for the formatting bar, an open note has it already', async ({
  context,
  page,
}) => {
  await seedNote(context, { title: 'Format', bodyHtml: '<p>text</p>' });
  await page.goto('/');
  /** How far the buttons go down, and how far the bar's foot is over theirs. */
  const openBar = async (note: Locator) => {
    const row = note.locator('[data-note-toolbar]');
    const before = await boxOf(row);
    await row.getByRole('button', { name: 'Formatting options' }).click();
    const bar = await boxOf(note.getByRole('toolbar', { name: 'Formatting options' }));
    const after = await boxOf(row);
    return [after.y - before.y, after.y + after.height - (bar.y + bar.height)];
  };
  const composer = page.locator('main .group\\/composer');
  await page.getByLabel('Take a note…').click();
  await expect(composer.locator('.tiptap')).toBeFocused();
  expect(await openBar(composer)).toEqual([35, 42]);
  await composer.getByRole('button', { name: 'Close', exact: true }).click();

  await openNoteCard(page, 'Format');
  const dialog = await settledEditor(page);
  await dialog.locator('.tiptap').click();
  expect(await openBar(dialog)).toEqual([0, 42]);
});

test('PAL-01, PAL-06: the palette is centred on the row of buttons, inside the window', async ({
  context,
  page,
}) => {
  await seedNote(context, { title: 'Palette', bodyHtml: '<p>text</p>' });
  await page.goto('/');
  const palette = page.getByRole('dialog', { name: /^Background options/ });
  /** The middle of the palette from the middle of the buttons, and its top from their foot. */
  const place = async (note: Locator) => {
    const row = note.locator('[data-note-toolbar]');
    await row.getByRole('button', { name: 'Background options', exact: true }).click();
    const [box, buttons] = [await boxOf(palette), await boxOf(row)];
    return {
      box,
      across: box.x + box.width / 2 - (buttons.x + buttons.width / 2),
      over: buttons.y + buttons.height - box.y,
    };
  };
  const card = cardRootByTitle(page, 'Palette');
  await card.hover();
  const onCard = await place(card);
  expect(onCard.box).toMatchObject({ width: 452, height: 105 });
  expect(onCard.across).toBeCloseTo(0, 0);
  expect(onCard.over).toBeCloseTo(5, 0);
  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);

  await openNoteCard(page, 'Palette');
  const dialog = await settledEditor(page);
  const onNote = await place(dialog);
  expect(onNote.across).toBeCloseTo(0, 0);
  expect(onNote.over).toBeCloseTo(5, 1);
  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);

  // With no room under the buttons it stands on the window's edge.
  await page.setViewportSize({ width: 1440, height: 260 });
  await settledEditor(page);
  expect((await place(dialog)).box.y).toBe(260 - 105);
});

test('MENU-04: the reminder box covers its button near the foot of the window, the menus go above', async ({
  context,
  page,
}) => {
  const height = 640;
  await page.setViewportSize({ width: 1440, height });
  const lines = Array.from({ length: 11 }, (_, i) => `<p>line ${i + 1}</p>`).join('');
  await seedNote(context, { title: 'Low', bodyHtml: lines });
  await page.goto('/');
  await openNoteCard(page, 'Low');
  const dialog = await settledEditor(page);

  const bell = dialog.getByRole('button', { name: 'Remind me', exact: true });
  const bellBox = await boxOf(bell);
  await bell.click();
  const box = page.locator('[data-reminder-box]');
  const menu = page.getByRole('menu', { name: 'Remind me later' });
  const reminder = await boxOf(menu);
  expect(reminder.x).toBeCloseTo(bellBox.x, 0);
  expect(reminder.y).toBeLessThan(bellBox.y + bellBox.height);
  // It stays where it is while the date and time take the place of the menu,
  // which is the shorter one in the evening ("Later today" is gone): then the
  // box moves up as far as it takes to keep "Save" in the window.
  await menu.getByRole('menuitem', { name: 'Pick date & time' }).click();
  await expect(box).toBeVisible();
  const picking = await boxOf(box);
  expect(picking.x).toBeCloseTo(reminder.x, 0);
  expect(picking.y).toBeCloseTo(Math.min(reminder.y, height - picking.height), 0);
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);

  const more = dialog.getByRole('button', { name: 'More', exact: true });
  const moreBox = await boxOf(more);
  await more.click();
  const options = await boxOf(page.getByRole('menu'));
  expect(options.x).toBeCloseTo(moreBox.x, 0);
  expect(options.y + options.height).toBeCloseTo(moreBox.y, 0);

  // The label panel opens in the same place, and its top does not follow its list.
  for (const name of ['Alpha', 'Beta', 'Gamma', 'Delta', 'Omega']) {
    await context.request.post('/api/labels', { data: { name } });
  }
  await page.getByRole('menuitem', { name: 'Add label' }).click();
  const field = page.getByRole('textbox', { name: 'Enter label name' });
  await expect(field).toBeFocused();
  const panel = page.getByRole('dialog', { name: 'Label note' });
  const first = await boxOf(panel);
  expect(first.x).toBeCloseTo(moreBox.x, 0);
  expect(first.y + first.height).toBeLessThanOrEqual(moreBox.y + 1);
  await field.fill('Omega');
  await expect.poll(async () => (await boxOf(panel)).height).toBeLessThan(first.height);
  expect((await boxOf(panel)).y).toBeCloseTo(first.y, 0);
});

test('with the extras on, "Close" stays inside the note', async ({ context, page }) => {
  await enableExtras(context);
  await seedNote(context, { title: 'Extras', bodyHtml: '<p>text</p>' });
  await page.goto('/');
  const inside = async (note: Locator) => {
    const [box, close] = [
      await boxOf(note),
      await boxOf(note.getByRole('button', { name: 'Close', exact: true })),
    ];
    return box.x + box.width - (close.x + close.width);
  };
  const composer = page.locator('main .group\\/composer');
  await page.getByLabel('Take a note…').click();
  await expect(composer.locator('.tiptap')).toBeFocused();
  await expect.poll(() => inside(composer)).toBe(16);
  await composer.getByRole('button', { name: 'Close', exact: true }).click();
  await openNoteCard(page, 'Extras');
  const dialog = await settledEditor(page);
  await expect.poll(() => inside(dialog)).toBe(16);
});

test('SNK-01: a snackbar stands 30px from the corner, and a new one takes its place', async ({
  context,
  page,
}) => {
  for (const title of ['One', 'Two']) await seedNote(context, { title });
  await page.goto('/');
  const outputs = snackbars(page).locator('output');
  for (const title of ['One', 'Two']) {
    const card = cardRootByTitle(page, title);
    await card.hover();
    await card.getByRole('button', { name: 'Archive', exact: true }).click();
    await expect(outputs).toHaveCount(1);
    await expect.poll(() => boxOf(outputs)).toEqual({ x: 30, y: 806, width: 452, height: 64 });
    await expect(cardByTitle(page, title)).toHaveCount(0);
  }
  await outputs.getByRole('button', { name: 'Dismiss' }).click();
  await expect(outputs).toHaveCount(0);
});

test('CARD-16: the disc of a person says who it is, and opens the collaborators', async ({
  browser,
  context,
  page,
}) => {
  const guest = await otherAccount(browser, 'Zoe Guest');
  const id = await seedNote(context, { title: 'Shared', bodyHtml: '<p>text</p>' });
  const invited = await context.request.post(`/api/notes/${id}/collaborators`, {
    data: { email: guest },
  });
  expect(invited.ok(), await invited.text()).toBeTruthy();
  await page.goto('/');
  const disc = cardRootByTitle(page, 'Shared').getByRole('button', {
    name: `Zoe Guest (${guest})`,
  });
  await expect(disc).toBeVisible();
  expect((await boxOf(disc)).width).toBeCloseTo(24, 0);
  await disc.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Collaborators' })).toBeVisible();
  await expect(dialog.getByText(guest)).toBeVisible();
});

/** Another account's address, for a note to be shared with. */
async function otherAccount(browser: Browser, name: string): Promise<string> {
  const context = await browser.newContext();
  const email = await signUpFreshUser(context, name);
  await context.close();
  return email;
}
