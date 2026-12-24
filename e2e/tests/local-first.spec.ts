import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';
import {
  accountDatabases,
  dumpLocalData,
  goOffline,
  goOnline,
  installOfflineSwitch,
  offlineSnackbar,
  serverNote,
  waitForLocalCopy,
} from './local-data.js';

/**
 * Local-first editing against the dev server (DECISIONS #63, #75): the corpus and
 * the outbox live in the account's IndexedDB database, so the board boots,
 * searches and takes edits with the server out of reach, and replays them in
 * order when it is back. Writing offline is an OpenKeep extra, so they are on.
 * The service-worker side (a real offline cold start) is in offline-pwa.spec.ts,
 * Keep's own offline mode in offline-keep.spec.ts.
 */

test.beforeEach(async ({ context, page }) => {
  await installOfflineSwitch(context);
  await signUpFreshUser(context);
  await enableExtras(context);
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
  // Two loads of the page and a long way in between.
  test.setTimeout(60_000);
  for (const title of ['Edit me', 'Archive me', 'Trash me', 'Restore me', 'Gone forever']) {
    await composeNote(page, { title, body: `${title} body` });
  }
  await trashFromCard(page, 'Restore me');
  await trashFromCard(page, 'Gone forever');
  await expect
    .poll(async () => (await serverNote(context, 'Gone forever'))?.trashedAt)
    .toBeTruthy();
  await waitForLocalCopy(page, 'Gone forever body');

  // The word on the connection waits its turn behind any other snackbar.
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await goOffline(context, page);
  await expect(offlineSnackbar(page)).toBeVisible();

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

/**
 * Lists (DECISIONS #80): each change to an item is a write of its own, and all
 * of them wait in the same outbox as the rest of the note.
 */
const listOnServer = async (context: BrowserContext, title: string) => {
  const res = await context.request.get('/api/notes');
  const notes = (await res.json()) as {
    title: string;
    items: { text: string; checked: boolean; indent: number }[];
  }[];
  return notes
    .find((n) => n.title === title)
    ?.items.map((i) => `${'  '.repeat(i.indent)}${i.checked ? '[x]' : '[ ]'} ${i.text}`);
};
const itemsIn = (page: Page) =>
  page.getByRole('dialog').getByRole('textbox', { name: 'List item' });
const failedSave = (page: Page) => page.getByText('Changes could not be saved.');

test('offline: a list’s items are edited, ticked, added and deleted, and all of it survives a reload', async ({
  context,
  page,
}) => {
  // Two loads of the page and a long way in between.
  test.setTimeout(60_000);
  await context.request.post('/api/notes', {
    data: {
      type: 'list',
      title: 'Groceries',
      items: ['milk', 'bread', 'coffee', 'rice'].map((text) => ({ text })),
    },
  });
  await page.reload();
  await waitForLocalCopy(page, 'coffee');
  await goOffline(context, page);
  await expect(offlineSnackbar(page)).toBeVisible();

  await openNoteCard(page, 'Groceries');
  const dialog = page.getByRole('dialog');
  await itemsIn(page).first().fill('oat milk');
  await dialog.getByRole('checkbox', { name: 'coffee' }).click();
  await itemsIn(page).nth(1).hover();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).nth(1).click();
  await dialog.getByRole('button', { name: 'Add list item' }).click();
  await page.keyboard.type('tea');
  await page.keyboard.press('Enter');
  await page.keyboard.type('sugar');
  await dialog.getByLabel('Title', { exact: true }).fill('Groceries, offline');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);

  // The board shows the list as it was left, and nothing complains.
  const expectOnBoard = async () => {
    const card = cardRootByTitle(page, 'Groceries, offline');
    for (const text of ['oat milk', 'rice', 'tea', 'sugar', 'coffee']) {
      await expect(card.getByText(text, { exact: true })).toBeVisible();
    }
    await expect(card.getByText('bread', { exact: true })).toHaveCount(0);
    await expect(card.getByRole('checkbox', { name: 'coffee' })).toBeChecked();
  };
  await expectOnBoard();
  await expect(failedSave(page)).toHaveCount(0);

  // Ticked from the card, too.
  await cardRootByTitle(page, 'Groceries, offline').getByRole('checkbox', { name: 'rice' }).click();

  await page.reload();
  await expectOnBoard();
  expect(await listOnServer(context, 'Groceries')).toEqual([
    '[ ] milk',
    '[ ] bread',
    '[ ] coffee',
    '[ ] rice',
  ]);

  await goOnline(context, page);
  const left = ['[ ] oat milk', '[x] coffee', '[x] rice', '[ ] tea', '[ ] sugar'];
  await expect
    .poll(() => listOnServer(context, 'Groceries, offline'), { timeout: 20_000 })
    .toEqual(left);
  await expect(failedSave(page)).toHaveCount(0);

  // A second outage in the same visit is no different from the first.
  await goOffline(context, page);
  await openNoteCard(page, 'Groceries, offline');
  await itemsIn(page).first().fill('soy milk');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  await goOnline(context, page);
  await expect
    .poll(async () => (await listOnServer(context, 'Groceries, offline'))?.[0], { timeout: 20_000 })
    .toBe('[ ] soy milk');
  await page.reload();
  await expect(cardRootByTitle(page, 'Groceries, offline').getByText('soy milk')).toBeVisible();
  expect(await listOnServer(context, 'Groceries, offline')).toEqual([
    '[ ] soy milk',
    ...left.slice(1),
  ]);
});

test('offline: a new list is on the board with its items, and takes more of them', async ({
  context,
  page,
}) => {
  await goOffline(context, page);
  await expect(offlineSnackbar(page)).toBeVisible();
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Packing');
  await page.getByRole('textbox', { name: 'List item' }).last().click();
  await page.keyboard.type('passport');
  await page.keyboard.press('Enter');
  await page.keyboard.type('charger');
  await page.getByRole('button', { name: 'Close' }).click();

  const card = cardRootByTitle(page, 'Packing');
  await expect(card.getByText('passport')).toBeVisible();
  await expect(card.getByText('charger')).toBeVisible();
  await card.getByRole('checkbox', { name: 'passport' }).click();
  await openNoteCard(page, 'Packing');
  await page.getByRole('dialog').getByRole('button', { name: 'Add list item' }).click();
  await page.keyboard.type('socks');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(card.getByText('socks')).toBeVisible();

  await page.reload();
  await expect(card.getByText('socks')).toBeVisible();
  await goOnline(context, page);
  await expect
    .poll(() => listOnServer(context, 'Packing'), { timeout: 20_000 })
    .toEqual(['[x] passport', '[ ] charger', '[ ] socks']);
  await expect(failedSave(page)).toHaveCount(0);
  await expect(card).toHaveCount(1);
});

/**
 * EDIT-09, measured on keep.google.com (2026-12-19): one note open on two
 * devices, one of them offline. After it reconnects Keep merges: edits to
 * different parts both survive, and edits to the same part keep both texts,
 * the device that synced later first. No dialog, no notice.
 */
const twoDevices = async (
  browser: Browser,
  context: BrowserContext,
  page: Page,
  title: string,
  body: string,
) => {
  await composeNote(page, { title, body });
  await waitForLocalCopy(page, title);
  const phone = await browser.newContext();
  await phone.addCookies(await context.cookies());
  const phonePage = await phone.newPage();
  await phonePage.goto('/');
  await expect(cardByTitle(phonePage, title)).toBeVisible();
  return { phone, phonePage };
};

const editBody = async (page: Page, title: string, keys: (page: Page) => Promise<void>) => {
  await openNoteCard(page, title);
  const editor = page.getByRole('dialog').locator('.note-editor [contenteditable="true"]');
  await editor.click();
  await keys(page);
  await page.waitForTimeout(700);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
};

const historyTexts = async (context: BrowserContext, id: string) => {
  const versions = (await (await context.request.get(`/api/notes/${id}/versions`)).json()) as {
    id: string;
  }[];
  return Promise.all(
    versions.map(async (v) =>
      (await context.request.get(`/api/notes/${id}/versions/${v.id}/download`)).text(),
    ),
  );
};

test('two devices edit different parts of a note, one offline: both edits survive (Keep)', async ({
  browser,
  context,
  page,
}) => {
  const { phone, phonePage } = await twoDevices(browser, context, page, 'Probe plan', 'original');

  // The laptop goes offline and types at the very start.
  await goOffline(context, page);
  await editBody(page, 'Probe plan', async (p) => {
    await p.keyboard.press('Control+Home');
    await p.keyboard.type('version A');
  });

  // The phone, online, appends and saves first.
  await editBody(phonePage, 'Probe plan', async (p) => {
    await p.keyboard.press('Control+End');
    await p.keyboard.type(' version B');
  });
  await expect
    .poll(async () => (await serverNote(context, 'Probe plan'))?.bodyHtml)
    .toContain('version B');

  await goOnline(context, page);
  await expect
    .poll(async () => (await serverNote(context, 'Probe plan'))?.bodyHtml, { timeout: 15_000 })
    .toBe('<p>version Aoriginal version B</p>');
  await expect(cardRootByTitle(page, 'Probe plan')).toContainText('version Aoriginal version B');
  // No dialog and no notice, as on Keep.
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // A reload paints the merged text, and the phone gets it too.
  await page.reload();
  await expect(cardRootByTitle(page, 'Probe plan')).toContainText('version Aoriginal version B');
  await expect(cardRootByTitle(phonePage, 'Probe plan')).toContainText(
    'version Aoriginal version B',
  );
  await phone.close();
});

test('two devices rewrite the same text, one offline: both texts are kept, the later first (Keep)', async ({
  browser,
  context,
  page,
}) => {
  const { phone, phonePage } = await twoDevices(browser, context, page, 'Rewrite', 'original');

  await goOffline(context, page);
  await editBody(page, 'Rewrite', async (p) => {
    await p.keyboard.press('ControlOrMeta+a');
    await p.keyboard.type('entirely A');
  });
  await editBody(phonePage, 'Rewrite', async (p) => {
    await p.keyboard.press('ControlOrMeta+a');
    await p.keyboard.type('entirely B');
  });
  await expect
    .poll(async () => (await serverNote(context, 'Rewrite'))?.bodyHtml)
    .toBe('<p>entirely B</p>');

  await goOnline(context, page);
  await expect
    .poll(async () => (await serverNote(context, 'Rewrite'))?.bodyHtml, { timeout: 15_000 })
    .toBe('<p>entirely Aentirely B</p>');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await page.reload();
  await expect(cardRootByTitle(page, 'Rewrite')).toContainText('entirely Aentirely B');

  // Version history still holds each device's own text.
  const note = await serverNote(context, 'Rewrite');
  const texts = await historyTexts(context, note!.id);
  expect(texts.some((t) => t.includes('entirely A') && !t.includes('entirely B'))).toBe(true);
  expect(texts.some((t) => t.includes('entirely B') && !t.includes('entirely A'))).toBe(true);
  await phone.close();
});

/** Opens a note and goes on with its text, until the write is queued. */
const writeOn = async (page: Page, title: string, words: string) => {
  await openNoteCard(page, title);
  await page.getByRole('dialog').locator('.note-editor [contenteditable="true"]').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(words);
  await page.waitForTimeout(700);
};

/** What the browser still has to send. */
const leftToSend = async (page: Page) =>
  (await dumpLocalData(page)).match(/outbox:\d|openkeep:draft/g);

test('words typed while the first save after a reconnection is on its way are kept once', async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Slow line', body: 'zero' });
  await waitForLocalCopy(page, 'zero');
  await goOffline(context, page);
  await writeOn(page, 'Slow line', ' one');

  let saves = 0;
  await page.route(/\/api\/notes\/[^/]+$/, async (route) => {
    if (route.request().method() === 'PATCH' && ++saves === 1) await page.waitForTimeout(2000);
    await route.continue();
  });
  await goOnline(context, page);
  await page.keyboard.type(' two');
  await expect
    .poll(async () => (await serverNote(context, 'Slow line'))?.bodyHtml, { timeout: 20_000 })
    .toContain('two');
  await expect.poll(() => leftToSend(page)).toBeNull();
  expect((await serverNote(context, 'Slow line'))?.bodyHtml).toBe('<p>zero one two</p>');
});

for (const fate of ['closed', 'open'] as const) {
  test(`what two tabs wrote in turn is kept once, with the first one ${fate}`, async ({
    context,
    page,
  }) => {
    test.slow();
    await composeNote(page, { title: 'In turn', body: 'zero' });
    await waitForLocalCopy(page, 'zero');
    await goOffline(context, page);
    await writeOn(page, 'In turn', ' one');

    const other = await context.newPage();
    await other.goto('/');
    await goOffline(context, other);
    await expect(cardRootByTitle(other, 'In turn')).toContainText('zero one', { timeout: 20_000 });
    await writeOn(other, 'In turn', ' two');
    if (fate === 'closed') await page.close();

    // Whichever of them gets there first.
    await goOnline(context, other);
    if (fate === 'open') await goOnline(context, page);
    await expect.poll(() => leftToSend(other), { timeout: 30_000 }).toBeNull();
    expect((await serverNote(context, 'In turn'))?.bodyHtml).toBe('<p>zero one two</p>');
    await expect(other.getByRole('dialog').locator('.note-editor')).toHaveText('zero one two');
  });
}

test('a tab in the background sends what was written in it once the connection is back', async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Behind', body: 'zero' });
  await waitForLocalCopy(page, 'zero');
  await goOffline(context, page);
  await writeOn(page, 'Behind', ' one');
  // The browser of these tests shows all of its tabs at once.
  await page.evaluate(
    `Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })`,
  );
  await goOnline(context, page);
  await expect
    .poll(async () => (await serverNote(context, 'Behind'))?.bodyHtml, { timeout: 20_000 })
    .toBe('<p>zero one</p>');
});

test('words typed offline are sent by their own tab, though another was opened meanwhile', async ({
  context,
  page,
}) => {
  test.slow();
  await composeNote(page, { title: 'Two tabs', body: 'zero' });
  await waitForLocalCopy(page, 'zero');
  await goOffline(context, page);
  await writeOn(page, 'Two tabs', ' one');

  const other = await context.newPage();
  const sentByOther: string[] = [];
  other.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/api/notes')) sentByOther.push(r.url());
  });
  await other.goto('/');
  await goOffline(context, other);
  await expect(cardRootByTitle(other, 'Two tabs')).toContainText('zero one', { timeout: 20_000 });
  await page.keyboard.type(' two');
  await page.waitForTimeout(700);

  await goOnline(context, other);
  await goOnline(context, page);
  await page.keyboard.type(' three');
  // Nothing is left to be sent, in either.
  await expect.poll(() => leftToSend(page), { timeout: 20_000 }).toBeNull();
  await expect
    .poll(async () => (await serverNote(context, 'Two tabs'))?.bodyHtml)
    .toBe('<p>zero one two three</p>');
  await expect(cardRootByTitle(other, 'Two tabs')).toContainText('zero one two three');
  expect(sentByOther).toEqual([]);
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
