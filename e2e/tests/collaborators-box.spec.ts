import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, seedNote, signUpFreshUser } from './helpers.js';

/**
 * Where Keep shows a note's collaborators, and what each way out leaves on the
 * screen: they take the place of the note they are on, the open one or the one
 * being written (observed on keep.google.com, 2026-12-23; MATRIX SHARE-08).
 */
test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context, 'Owner');
  await seedNote(context, { title: 'Quiet plan', bodyHtml: '<p>just me</p>' });
  await page.goto('/');
  await expect(cardByTitle(page, 'Quiet plan')).toBeVisible();
});

const people = (page: Page) => page.getByRole('region', { name: 'Collaborators' });
const field = (page: Page) =>
  people(page).getByRole('textbox', { name: 'Person or email to share with' });
const answer = (page: Page, name: string) =>
  people(page).getByRole('button', { name, exact: true });
const note = (page: Page) => page.getByRole('dialog', { name: 'Quiet plan' });
const question = (page: Page) => page.getByRole('alertdialog', { name: /^Discard changes\?/ });
const noDialog = (page: Page) => expect(page.getByRole('dialog')).toHaveCount(0);
/** Where the note's sheet is, once it stands still: its top and its height. */
const sheet = async (page: Page) => {
  const box = await page.getByRole('dialog').boundingBox();
  return box && [box.x, box.y, box.width, box.height];
};
const cardButton = async (page: Page) => {
  const card = cardRootByTitle(page, 'Quiet plan');
  await card.hover();
  return card.getByRole('button', { name: 'Collaborator' });
};
const onBoard = async (context: BrowserContext) =>
  ((await (await context.request.get('/api/notes')).json()) as { title: string }[]).map(
    (n) => n.title,
  );

test('SHARE-08: a card opens its note on its people, and Escape closes both', async ({ page }) => {
  const button = await cardButton(page);
  await button.click();
  await expect(field(page)).toBeFocused();
  await expect(page).toHaveURL(/#NOTE\//);
  await expect.poll(() => sheet(page)).toEqual([420, 263.5, 600, 257]);
  // Nothing else of the note is on the screen.
  await expect(page.getByRole('dialog').locator('.tiptap')).toBeHidden();
  await page.keyboard.press('Escape');
  await noDialog(page);
  await expect(page).toHaveURL(/#home$/);
  await expect(button).toBeFocused();

  // So does a press beside them.
  await button.click();
  await expect(field(page)).toBeFocused();
  await page.mouse.click(1250, 130);
  await noDialog(page);

  // Cancel gives the note, open, with the focus on the way back to them.
  await (await cardButton(page)).click();
  await answer(page, 'Cancel').click();
  await expect(note(page).locator('.tiptap')).toBeVisible();
  await expect(people(page)).toHaveCount(0);
  await expect(note(page).getByRole('button', { name: 'Collaborator' })).toBeFocused();
  await expect(page.getByTestId('tooltip')).toHaveText('Collaborator');
});

test('SHARE-08: over an open note they keep its place, and a question guards what was lined up', async ({
  page,
}) => {
  await cardByTitle(page, 'Quiet plan').click();
  await expect.poll(async () => (await sheet(page))?.[2]).toBe(600);
  await expect(note(page).locator('.tiptap')).toBeFocused();
  const [, top] = (await sheet(page)) ?? [];
  await note(page).getByRole('button', { name: 'Collaborator' }).click();
  await expect(field(page)).toBeFocused();
  expect((await people(page).boundingBox())?.y).toBe(top);
  // The note's own keys rest while they are up.
  await page.keyboard.press('Control+Shift+8');
  await field(page).fill('friend@example.com');
  await page.keyboard.press('Enter');

  await page.keyboard.press('Escape');
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(field(page)).toBeFocused();
  await expect(people(page).getByText('friend@example.com', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await question(page).getByRole('button', { name: 'Discard' }).click();
  await noDialog(page);
  await expect(page).toHaveURL(/#home$/);
  await expect(cardRootByTitle(page, 'Quiet plan').getByRole('checkbox')).toHaveCount(0);
});

test('SHARE-08: in the composer they take its place, and only their answers or a question leave them', async ({
  context,
  page,
}) => {
  const composer = page.locator('main .group\\/composer');
  const words = composer.locator('.tiptap');
  const write = async (text: string) => {
    await page.getByRole('textbox', { name: 'Take a note…' }).first().click();
    await expect(words).toBeFocused();
    await page.keyboard.type(text);
    await composer.getByRole('button', { name: 'Collaborator' }).click();
    await expect(field(page)).toBeFocused();
    await expect(words).toBeHidden();
  };
  const place = await page.getByRole('textbox', { name: 'Take a note…' }).first().boundingBox();
  await write('first draft');
  const box = await people(page).boundingBox();
  expect([box?.width, box?.height]).toEqual([600, 257]);
  expect(box?.y).toBeCloseTo((place?.y ?? 0) - 1, 0);

  // Nothing lined up: Escape only leaves the field, and a press beside does nothing.
  await page.keyboard.press('Escape');
  await expect(field(page)).not.toBeFocused();
  await page.mouse.click(1300, 700);
  await expect(people(page)).toBeVisible();
  await answer(page, 'Cancel').click();
  await expect(words).toBeVisible();
  await expect(composer.getByRole('button', { name: 'Collaborator' })).toBeFocused();

  // Saved, they wait on the draft.
  await composer.getByRole('button', { name: 'Collaborator' }).click();
  await field(page).fill('friend@example.com');
  await answer(page, 'Save').click();
  const disc = composer.getByRole('button', { name: 'Shared with friend@example.com' });
  await disc.click();
  await expect(people(page).getByText('friend@example.com', { exact: true })).toBeVisible();

  // Discarding what was changed ends the draft as well; the words are kept.
  await answer(page, 'Delete friend@example.com').click();
  await page.keyboard.press('Escape');
  await question(page).getByRole('button', { name: 'Discard' }).click();
  await expect(people(page)).toHaveCount(0);
  await expect(words).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Take a note…' }).first()).toBeFocused();
  await expect(cardRootByTitle(page, 'Quiet plan')).toBeVisible();
  await expect(page.locator('main').getByText('first draft')).toBeVisible();

  // Ctrl+Enter saves the people and the note with them.
  await write('second draft');
  await page.keyboard.press('Control+Enter');
  await expect(people(page)).toHaveCount(0);
  await expect(words).toHaveCount(0);
  await expect(page.locator('main').getByText('second draft')).toBeVisible();
  await expect.poll(async () => (await onBoard(context)).length).toBe(3);
});
