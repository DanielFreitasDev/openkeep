import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';
import {
  accountDatabases,
  dumpLocalData,
  goOffline,
  goOnline,
  installOfflineSwitch,
  serverNote,
  waitForLocalCopy,
} from './local-data.js';

/**
 * Local-first editing against the dev server (DECISIONS #63): the corpus and
 * the outbox live in the account's IndexedDB database, so the board boots,
 * searches and takes edits with the server out of reach, and replays them in
 * order when it is back. The service-worker side (a real offline cold start)
 * is in offline-pwa.spec.ts.
 */

test.beforeEach(async ({ context, page }) => {
  await installOfflineSwitch(context);
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

const trashFromCard = async (page: Page, title: string) => {
  await cardRootByTitle(page, title).hover();
  await cardRootByTitle(page, title).getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete note' }).click();
};

test('with the server unreachable, a reload boots from the local copy and search works on it', async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Apples list', body: 'green apples' });
  await composeNote(page, { title: 'Banana bread', body: 'ripe bananas' });
  await waitForLocalCopy(page, 'ripe bananas');

  await context.route('**/api/**', (route) => route.abort('internetdisconnected'));
  await page.reload();
  await expect(cardByTitle(page, 'Apples list')).toBeVisible();
  await expect(cardByTitle(page, 'Banana bread')).toBeVisible();

  await page.getByRole('textbox', { name: 'Search' }).fill('bananas');
  await expect(cardByTitle(page, 'Banana bread')).toBeVisible();
  await expect(cardByTitle(page, 'Apples list')).toHaveCount(0);
});

test('a link to a note made on another device opens, though the local copy predates it', async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Seen here', body: 'kept on this device' });
  await waitForLocalCopy(page, 'kept on this device');

  // Made elsewhere (another device, the API): not in the copy the board boots from.
  const res = await context.request.post('/api/notes', {
    data: { title: 'Made elsewhere', bodyHtml: '<p>from another device</p>' },
  });
  expect(res.ok()).toBeTruthy();
  const { id } = (await res.json()) as { id: string };

  await page.goto(`/?note=${id}`);
  const editor = page.getByRole('dialog');
  await expect(editor.getByLabel('Title', { exact: true })).toHaveValue('Made elsewhere');
  await expect(editor.getByText('from another device')).toBeVisible();
});

test('offline: create, edit, archive, trash, restore and delete survive a reload and replay in order', async ({
  context,
  page,
}) => {
  for (const title of ['Edit me', 'Archive me', 'Trash me', 'Restore me', 'Gone forever']) {
    await composeNote(page, { title, body: `${title} body` });
  }
  await trashFromCard(page, 'Restore me');
  await trashFromCard(page, 'Gone forever');
  await expect
    .poll(async () => (await serverNote(context, 'Gone forever'))?.trashedAt)
    .toBeTruthy();
  await waitForLocalCopy(page, 'Gone forever body');

  await goOffline(context, page);
  await expect(page.getByText("You are offline. Changes can't be saved right now.")).toBeVisible();

  // Edit a title.
  await openNoteCard(page, 'Edit me');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title', { exact: true }).fill('Edited offline');
  await page.waitForTimeout(700); // autosave debounce → queued write
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);

  // Archive, trash, create.
  await cardRootByTitle(page, 'Archive me').hover();
  await cardRootByTitle(page, 'Archive me')
    .getByRole('button', { name: 'Archive', exact: true })
    .click();
  await trashFromCard(page, 'Trash me');
  await composeNote(page, { title: 'Born offline', body: 'never seen by the server' });

  // Restore one, delete the other forever.
  await page.getByRole('link', { name: 'Trash' }).click();
  await cardRootByTitle(page, 'Restore me').hover();
  await cardRootByTitle(page, 'Restore me')
    .getByRole('button', { name: 'Restore', exact: true })
    .click();
  await cardRootByTitle(page, 'Gone forever').hover();
  await cardRootByTitle(page, 'Gone forever')
    .getByRole('button', { name: 'Delete forever' })
    .click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(cardByTitle(page, 'Gone forever')).toHaveCount(0);

  // Still offline: a reload keeps every one of those changes.
  await page.goto('/');
  await page.reload();
  await expect(cardByTitle(page, 'Edited offline')).toBeVisible();
  await expect(cardByTitle(page, 'Born offline')).toBeVisible();
  await expect(cardByTitle(page, 'Restore me')).toBeVisible();
  await expect(cardByTitle(page, 'Archive me')).toHaveCount(0);
  await expect(cardByTitle(page, 'Trash me')).toHaveCount(0);
  await page.getByRole('link', { name: 'Trash' }).click();
  await expect(cardByTitle(page, 'Trash me')).toBeVisible();
  await expect(cardByTitle(page, 'Gone forever')).toHaveCount(0);
  // Nothing has reached the server yet.
  expect((await serverNote(context, 'Edit me'))?.title).toBe('Edit me');

  await goOnline(context, page);
  await expect
    .poll(
      async () => {
        const [edited, born, archived, trashed, restored, gone] = await Promise.all([
          serverNote(context, 'Edited offline'),
          serverNote(context, 'Born offline'),
          serverNote(context, 'Archive me'),
          serverNote(context, 'Trash me'),
          serverNote(context, 'Restore me'),
          serverNote(context, 'Gone forever'),
        ]);
        return {
          edited: !!edited,
          born: born?.bodyHtml.includes('never seen by the server') ?? false,
          archived: archived?.archived ?? false,
          trashed: !!trashed?.trashedAt,
          restored: restored ? restored.trashedAt === null : false,
          gone: gone === undefined,
        };
      },
      { timeout: 20_000 },
    )
    .toEqual({
      edited: true,
      born: true,
      archived: true,
      trashed: true,
      restored: true,
      gone: true,
    });
});

test('two devices edit one note offline: the first to sync wins, the other text goes to version history', async ({
  browser,
  context,
  page,
}) => {
  await composeNote(page, { title: 'Shared plan', body: 'original' });
  await waitForLocalCopy(page, 'Shared plan');

  // The same account on a second device.
  const phone = await browser.newContext();
  await phone.addCookies(await context.cookies());
  const phonePage = await phone.newPage();
  await phonePage.goto('/');
  await expect(cardByTitle(phonePage, 'Shared plan')).toBeVisible();

  // The laptop goes offline and edits the body.
  await goOffline(context, page);
  await openNoteCard(page, 'Shared plan');
  const laptopEditor = page.getByRole('dialog').locator('.note-editor [contenteditable="true"]');
  await laptopEditor.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' from the laptop');
  await page.waitForTimeout(700);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  // Meanwhile the phone, online, edits the same body and saves first.
  await openNoteCard(phonePage, 'Shared plan');
  const phoneEditor = phonePage
    .getByRole('dialog')
    .locator('.note-editor [contenteditable="true"]');
  await phoneEditor.click();
  await phonePage.keyboard.press('End');
  await phonePage.keyboard.type(' from the phone');
  await phonePage.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect
    .poll(async () => (await serverNote(context, 'Shared plan'))?.bodyHtml)
    .toContain('from the phone');

  // The laptop reconnects: it is told, and nothing is lost.
  await goOnline(context, page);
  await expect(page.getByText('This note was also changed on another device.')).toBeVisible({
    timeout: 15_000,
  });
  const note = await serverNote(context, 'Shared plan');
  expect(note?.bodyHtml).toContain('from the phone');
  expect(note?.bodyHtml).not.toContain('from the laptop');
  await expect(cardRootByTitle(page, 'Shared plan')).toContainText('from the phone');

  const versions = (await (
    await context.request.get(`/api/notes/${note?.id}/versions`)
  ).json()) as { id: string }[];
  const texts = await Promise.all(
    versions.map(async (v) =>
      (await context.request.get(`/api/notes/${note?.id}/versions/${v.id}/download`)).text(),
    ),
  );
  expect(texts.some((t) => t.includes('from the laptop'))).toBe(true);
  await phone.close();
});

test('signing out leaves nothing of the account in the browser; the next account sees none of it', async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Alpha secret', body: 'the vault code' });
  await waitForLocalCopy(page, 'the vault code');
  expect(await accountDatabases(page)).toHaveLength(1);

  await page.getByRole('button', { name: 'OpenKeep account' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  expect(await accountDatabases(page)).toEqual([]);
  const afterSignOut = await dumpLocalData(page);
  expect(afterSignOut).not.toContain('Alpha secret');
  expect(afterSignOut).not.toContain('vault code');
  expect(afterSignOut).not.toContain('openkeep:local-account');

  // Somebody else signs in on the same browser.
  await signUpFreshUser(context, 'Second user');
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await page.getByRole('textbox', { name: 'Search' }).fill('vault');
  await expect(cardByTitle(page, 'Alpha secret')).toHaveCount(0);
  await page.goto('/');
  await composeNote(page, { title: 'Beta note' });
  await waitForLocalCopy(page, 'Beta note');
  const second = await dumpLocalData(page);
  expect(second).not.toContain('Alpha secret');
  expect(second).not.toContain('vault code');
  expect(await accountDatabases(page)).toHaveLength(1);
});

test('another account signing in without a sign-out first still wipes the previous one', async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Gamma private', body: 'gamma body' });
  await waitForLocalCopy(page, 'gamma body');
  const [first] = await accountDatabases(page);

  // The session ends without a sign-out here (it expired, or was revoked from
  // another device) and somebody else signs in on this browser.
  await context.clearCookies();
  await signUpFreshUser(context, 'Delta');
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await expect(cardByTitle(page, 'Gamma private')).toHaveCount(0);
  await composeNote(page, { title: 'Delta own' });
  await waitForLocalCopy(page, 'Delta own');

  const dbs = await accountDatabases(page);
  expect(dbs).toHaveLength(1);
  expect(dbs).not.toContain(first);
  expect(await dumpLocalData(page)).not.toContain('gamma body');
});
