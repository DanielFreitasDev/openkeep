import type { FullNote } from '@openkeep/shared';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  openNoteCard,
  openSharedNote,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';

/**
 * What is done to whole notes from a card, the selection bar, the keyboard or
 * the open note (MATRIX BOARD-01…03, SEL-01, PAGE-07): Keep's order, words,
 * Undo and questions, measured on keep.google.com and read in its script on
 * 2026-12-22.
 */

/** Creates the notes from the bottom of the board to its top. */
async function board(context: BrowserContext, page: Page, ...titles: string[]) {
  const ids: Record<string, string> = {};
  for (const title of titles.toReversed()) {
    const made = await context.request.post('/api/notes', {
      data: { type: 'text', title, bodyHtml: '<p>x</p>' },
    });
    ids[title] = ((await made.json()) as { id: string }).id;
  }
  await page.goto('/');
  await expect.poll(() => shown(page)).toEqual(titles);
  return ids;
}

/** The titles of the cards, from the top of the board. */
const shown = (page: Page) =>
  page
    .locator('[data-card-open]')
    .evaluateAll((cards) => cards.map((card) => card.getAttribute('aria-label')));

const bar = (page: Page) => page.getByTestId('selection-bar');
const snackbar = (page: Page, message: string) =>
  page.locator('[data-snackbars]').getByText(message, { exact: true });
const said = (page: Page) => page.getByTestId('live-announcer');

async function select(page: Page, ...titles: string[]) {
  for (const title of titles) {
    const card = cardRootByTitle(page, title);
    await card.hover();
    await card.getByRole('button', { name: 'Select note' }).click();
  }
}

/** Its entry in the card's More menu. */
async function fromMenu(page: Page, title: string, item: string) {
  const card = cardRootByTitle(page, title);
  await card.hover();
  await card.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/** Two accounts, and a note of the first that the second one is on too. */
async function sharedNote(browser: Browser, title: string) {
  const [mine, theirs] = await Promise.all([
    browser.newContext({ locale: 'en-US' }),
    browser.newContext({ locale: 'en-US' }),
  ]);
  await signUpFreshUser(mine, 'Owner');
  const email = await signUpFreshUser(theirs, 'Friend');
  const made = await mine.request.post('/api/notes', {
    data: { type: 'text', title, bodyHtml: '<p>x</p>' },
  });
  const { id } = (await made.json()) as { id: string };
  const invite = await mine.request.post(`/api/notes/${id}/collaborators`, { data: { email } });
  expect(invite.ok()).toBeTruthy();
  return {
    id,
    owner: await mine.newPage(),
    friend: await theirs.newPage(),
    close: () => Promise.all([mine.close(), theirs.close()]),
  };
}

test('archived notes go to the top in the order they were picked, and Undo gives every place back', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await board(context, page, 'Alpha', 'Bravo', 'Charlie', 'Delta');
  await select(page, 'Alpha', 'Charlie');
  await expect(bar(page).getByText('2 selected')).toBeVisible();
  await expect(said(page)).toHaveText('2 notes selected');

  await page.keyboard.press('e');
  await expect.poll(() => shown(page)).toEqual(['Bravo', 'Delta']);
  await expect(snackbar(page, '2 notes archived')).toBeVisible();
  await expect(bar(page)).toHaveCount(0);

  await page.locator('[data-snackbars]').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => shown(page)).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta']);
  await expect(snackbar(page, 'Action undone')).toBeVisible();

  await page.keyboard.press('Control+y');
  await expect(snackbar(page, 'Action redone')).toBeVisible();
  await expect.poll(() => shown(page)).toEqual(['Bravo', 'Delta']);

  // Another view takes the snackbar down and has nothing to undo.
  await page.getByRole('link', { name: 'Archive' }).click();
  await expect.poll(() => shown(page)).toEqual(['Charlie', 'Alpha']);
  await expect(page.locator('[data-snackbars] output')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await page.reload();
  await expect.poll(() => shown(page)).toEqual(['Charlie', 'Alpha']);
});

test('the keys act on the card with the focus, which hands it on when it goes', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await board(context, page, 'Alpha', 'Bravo', 'Charlie');
  // Off the composer, which takes the focus as the app loads (Keep).
  await page.getByRole('button', { name: 'Refresh' }).focus();
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(cardByTitle(page, 'Bravo')).toBeFocused();

  await page.keyboard.press('Shift+j');
  await expect.poll(() => shown(page)).toEqual(['Alpha', 'Charlie', 'Bravo']);
  await expect(said(page)).toHaveText('Note moved to index 2');

  await page.keyboard.press('f');
  await expect(said(page)).toHaveText('Note pinned');
  await expect.poll(() => shown(page)).toEqual(['Bravo', 'Alpha', 'Charlie']);
  await expect(page.locator('[data-snackbars]').getByText('Note pinned')).toHaveCount(0);

  await page.keyboard.press('Delete');
  await expect(snackbar(page, 'Note unpinned and trashed')).toBeVisible();
  await expect.poll(() => shown(page)).toEqual(['Alpha', 'Charlie']);
  await expect(cardByTitle(page, 'Alpha')).toBeFocused();

  await page.keyboard.press('Control+z');
  await expect.poll(() => shown(page)).toEqual(['Bravo', 'Alpha', 'Charlie']);
  await expect(page.getByRole('heading', { name: 'Pinned' })).toBeVisible();
});

test('the open note answers to the same keys, and closes when it leaves its view', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await board(context, page, 'Alpha', 'Bravo');
  await openNoteCard(page, 'Bravo');
  const editor = await settledEditor(page);
  // Off the text, where they would be letters.
  await editor.getByRole('button', { name: 'More', exact: true }).focus();

  await page.keyboard.press('f');
  await expect(editor.getByRole('button', { name: 'Unpin' })).toBeVisible();
  await page.keyboard.press('e');
  await expect(editor).toHaveCount(0);
  await expect(snackbar(page, 'Note unpinned and archived')).toBeVisible();
  await expect.poll(() => shown(page)).toEqual(['Alpha']);

  await page.keyboard.press('Control+z');
  await expect.poll(() => shown(page)).toEqual(['Bravo', 'Alpha']);

  await openNoteCard(page, 'Alpha');
  await settledEditor(page);
  await editor.getByRole('button', { name: 'More', exact: true }).focus();
  await page.keyboard.press('Delete');
  await expect(editor).toHaveCount(0);
  await expect(snackbar(page, 'Note trashed')).toBeVisible();
  await expect.poll(() => shown(page)).toEqual(['Bravo']);
});

test('a label put on from the bar keeps the selection, and Ctrl+Z takes it off', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await context.request.post('/api/labels', { data: { name: 'Trips' } });
  await board(context, page, 'Alpha', 'Bravo');
  await select(page, 'Alpha', 'Bravo');
  await bar(page).getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Add label' }).click();
  await page.getByRole('checkbox', { name: 'Trips' }).check();
  // Esc closes what is open over the bar, and only the next one the selection.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('checkbox', { name: 'Trips' })).toHaveCount(0);
  await expect(bar(page).getByText('2 selected')).toBeVisible();

  const chips = page.locator('[data-label-chip]');
  await expect(chips).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(chips).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);
});

test('copies are on top in the order of their originals, and their Undo leaves none behind', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await board(context, page, 'Alpha', 'Bravo');
  await select(page, 'Bravo', 'Alpha');
  await bar(page).getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Make a copy' }).click();
  await expect(snackbar(page, '2 notes created')).toBeVisible();
  await expect.poll(() => shown(page)).toEqual(['Alpha', 'Bravo', 'Alpha', 'Bravo']);

  await page.locator('[data-snackbars]').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => shown(page)).toEqual(['Alpha', 'Bravo']);
  await expect
    .poll(async () => {
      const kept = (await (await context.request.get('/api/notes')).json()) as FullNote[];
      return kept.length;
    })
    .toBe(2);
});

test('another view, or the other layout, starts over: no selection, no snackbar, from the top', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await board(context, page, 'Alpha', 'Bravo');
  await fromMenu(page, 'Bravo', 'Delete note');
  await expect(snackbar(page, 'Note trashed')).toBeVisible();
  await select(page, 'Alpha');
  await page.getByRole('link', { name: 'Reminders' }).click();
  await expect(said(page)).toHaveText('Switched to Reminders view');
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator('[data-snackbars] output')).toHaveCount(0);

  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  await select(page, 'Alpha');
  await page.keyboard.press('Control+g');
  await expect(said(page)).toHaveText('Switched to List view');
  await expect(bar(page)).toHaveCount(0);

  await page.getByRole('textbox', { name: 'Search' }).fill('alp');
  await expect(said(page)).toHaveText('1 search result');
  await page.getByRole('textbox', { name: 'Search' }).fill('nothing like it');
  await expect(said(page)).toHaveText('0 search results');
});

test('a note that others are on is deleted only once the question is answered, and with no Undo', async ({
  browser,
}) => {
  const { owner, friend, close } = await sharedNote(browser, 'Team plan');
  await Promise.all([owner.goto('/'), friend.goto('/')]);
  await openSharedNote(friend, 'Team plan');
  await friend.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(friend.getByRole('dialog')).toHaveCount(0);

  await fromMenu(owner, 'Team plan', 'Delete note');
  const question = owner.getByRole('alertdialog', { name: 'Delete note?' });
  await expect(
    question.getByText("Deleted note won't be visible to anyone that you shared the note with."),
  ).toBeVisible();
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toHaveCount(0);
  await expect(cardByTitle(owner, 'Team plan')).toBeVisible();

  await fromMenu(owner, 'Team plan', 'Delete note');
  await question.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(cardByTitle(owner, 'Team plan')).toHaveCount(0);
  await expect(owner.locator('[data-snackbars]').getByRole('button', { name: 'Undo' })).toHaveCount(
    0,
  );
  await expect(cardByTitle(friend, 'Team plan')).toHaveCount(0);
  await close();
});

test('"Remove myself" takes me off somebody else’s note, which stays theirs', async ({
  browser,
}) => {
  const { owner, friend, close } = await sharedNote(browser, 'Team plan');
  await Promise.all([owner.goto('/'), friend.goto('/')]);
  await openSharedNote(friend, 'Team plan');
  const editor = friend.getByRole('dialog');
  await settledEditor(friend);
  await editor.getByRole('button', { name: 'More', exact: true }).click();
  await expect(friend.getByRole('menuitem', { name: 'Delete note' })).toHaveCount(0);
  await friend.getByRole('menuitem', { name: 'Remove myself' }).click();

  const question = friend.getByRole('alertdialog', { name: 'Delete note?' });
  await expect(question.getByText('This note will no longer be shared with you.')).toBeVisible();
  await question.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(snackbar(friend, 'Note deleted')).toBeVisible();
  await expect(cardByTitle(friend, 'Team plan')).toHaveCount(0);

  await expect(cardByTitle(owner, 'Team plan')).toBeVisible();
  await expect(cardRootByTitle(owner, 'Team plan').getByLabel('Shared with')).toHaveCount(0);
  await close();
});

test('a note taken from under its reader closes and says so', async ({ browser }) => {
  const { owner, friend, close } = await sharedNote(browser, 'Team plan');
  await Promise.all([owner.goto('/'), friend.goto('/')]);
  await openSharedNote(friend, 'Team plan');
  await settledEditor(friend);

  await cardRootByTitle(owner, 'Team plan').hover();
  await cardRootByTitle(owner, 'Team plan').getByRole('button', { name: 'Collaborator' }).click();
  await owner
    .getByRole('dialog')
    .getByRole('button', { name: /^Delete / })
    .click();
  await owner.getByRole('button', { name: 'Save', exact: true }).click();

  await expect(snackbar(friend, 'Note was unshared.')).toBeVisible();
  await expect(friend.getByRole('dialog')).toHaveCount(0);
  await expect(cardByTitle(friend, 'Team plan')).toHaveCount(0);
  await close();
});
