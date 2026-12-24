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

test('composer saves on click-away; an empty one closes without a trace', async ({ page }) => {
  await page.getByLabel('Take a note…').click();
  await page.getByLabel('Title', { exact: true }).fill('Click away note');
  await page.getByRole('textbox', { name: 'Take a note…' }).fill('saved by clicking outside');
  await page.locator('main').click({ position: { x: 10, y: 400 } });
  await expect(cardByTitle(page, 'Click away note')).toBeVisible();
  await expect(page.getByText('saved by clicking outside')).toBeVisible();

  // An empty composer closes without a trace, as Keep's does: no note, no
  // snackbar.
  await page.getByLabel('Take a note…').click();
  await expect(page.getByLabel('Title', { exact: true })).toBeVisible();
  await page.locator('main').click({ position: { x: 10, y: 400 } });
  await expect(page.getByLabel('Title', { exact: true })).toBeHidden();
  await page.waitForTimeout(800);
  await expect(page.getByText('Empty note discarded')).toHaveCount(0);
  await expect(page.locator('[data-note-id]')).toHaveCount(1);
});

test('pinning creates PINNED/OTHERS sections and unpin restores', async ({ page }) => {
  await composeNote(page, { title: 'Stays below', body: 'other' });
  await composeNote(page, { title: 'Goes on top', body: 'pin me' });

  await expect(page.getByRole('heading', { name: 'Pinned' })).toHaveCount(0);

  await cardRootByTitle(page, 'Goes on top').hover();
  await cardRootByTitle(page, 'Goes on top')
    .getByRole('button', { name: 'Pin', exact: true })
    .click();

  await expect(page.getByRole('heading', { name: 'Pinned' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Others' })).toBeVisible();

  await cardRootByTitle(page, 'Goes on top').hover();
  await cardRootByTitle(page, 'Goes on top')
    .getByRole('button', { name: 'Unpin', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Pinned' })).toHaveCount(0);
});

test('card buttons survive an imprecise click (press, small move, release)', async ({ page }) => {
  await composeNote(page, { title: 'Jittery click', body: 'pin me' });

  const card = cardRootByTitle(page, 'Jittery click');
  await card.hover();
  const pin = card.getByRole('button', { name: 'Pin', exact: true });
  const box = await pin.boundingBox();
  if (!box) throw new Error('pin button not visible');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  // Real pointers drift a few pixels between press and release. That must not
  // arm the card's drag or otherwise swallow the click.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 5, y + 4, { steps: 5 });
  await page.mouse.up();

  await expect(page.getByRole('heading', { name: 'Pinned' })).toBeVisible();
});

test('archive with undo snackbar', async ({ page }) => {
  await composeNote(page, { title: 'Archive me', body: 'x' });

  await cardRootByTitle(page, 'Archive me').hover();
  await cardRootByTitle(page, 'Archive me')
    .getByRole('button', { name: 'Archive', exact: true })
    .click();

  await expect(cardByTitle(page, 'Archive me')).toHaveCount(0);
  await expect(page.getByText('Note archived')).toBeVisible();

  await page.getByRole('link', { name: 'Archive' }).click();
  await expect(cardByTitle(page, 'Archive me')).toBeVisible();

  await page.getByRole('link', { name: 'Notes' }).click();
  await composeNote(page, { title: 'Undo archive', body: 'y' });
  await cardRootByTitle(page, 'Undo archive').hover();
  await cardRootByTitle(page, 'Undo archive')
    .getByRole('button', { name: 'Archive', exact: true })
    .click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(cardByTitle(page, 'Undo archive')).toBeVisible();
});

test('trash lifecycle: banner, restore, delete forever, empty trash', async ({ page }) => {
  await composeNote(page, { title: 'Trash one', body: '1' });
  await composeNote(page, { title: 'Trash two', body: '2' });

  for (const title of ['Trash one', 'Trash two']) {
    await cardRootByTitle(page, title).hover();
    await cardRootByTitle(page, title).getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete note' }).click();
    await expect(cardByTitle(page, title)).toHaveCount(0);
    await expect(page.getByText('Note trashed').last()).toBeVisible();
  }

  await page.getByRole('link', { name: 'Trash' }).click();
  await expect(page.getByText('Notes in Trash are deleted after 7 days.')).toBeVisible();
  await expect(cardByTitle(page, 'Trash one')).toBeVisible();

  // Restore one.
  await cardRootByTitle(page, 'Trash one').hover();
  await cardRootByTitle(page, 'Trash one')
    .getByRole('button', { name: 'Restore', exact: true })
    .click();
  await expect(cardByTitle(page, 'Trash one')).toHaveCount(0);

  // Delete the other forever (confirm dialog).
  await cardRootByTitle(page, 'Trash two').hover();
  await cardRootByTitle(page, 'Trash two').getByRole('button', { name: 'Delete forever' }).click();
  const question = page.getByRole('alertdialog', { name: 'Delete note forever?' });
  await question.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Note deleted')).toBeVisible();
  await expect(page.getByText('No notes in Trash', { exact: true })).toBeVisible();

  // Empty trash with a fresh throwaway.
  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  await composeNote(page, { title: 'For emptying', body: 'z' });
  await cardRootByTitle(page, 'For emptying').hover();
  await cardRootByTitle(page, 'For emptying')
    .getByRole('button', { name: 'More', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Delete note' }).click();
  await page.getByRole('link', { name: 'Trash' }).click();
  await page.getByRole('button', { name: 'Empty Trash' }).first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Empty Trash' }).click();
  await expect(page.getByText('No notes in Trash', { exact: true })).toBeVisible();
});

test('editor autosave survives reload', async ({ page }) => {
  await composeNote(page, { title: 'Autosave note', body: 'first line' });

  await cardByTitle(page, 'Autosave note').click();
  const editorBody = page.getByRole('dialog').locator('.tiptap');
  await editorBody.click();
  await editorBody.pressSequentially(' plus autosaved text');
  await page.waitForTimeout(900); // > 500ms debounce + request
  await page.reload();

  // ?note=<id> deep link reopens the editor after reload.
  await expect(page.getByRole('dialog').locator('.tiptap')).toContainText('plus autosaved text');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('leaving the title or the body saves at once, without waiting for the debounce', async ({
  page,
}) => {
  await composeNote(page, { title: 'Blur me', body: 'start' });
  await openNoteCard(page, 'Blur me');
  const dialog = page.getByRole('dialog');
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await expect(title).toHaveValue('Blur me');

  // Frozen timers: the 500ms autosave debounce can never fire, so whatever
  // PATCH arrives is the blur's own flush.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60_000));

  await title.click();
  await title.press('End');
  await title.pressSequentially(' twice');
  const titleSaved = page.waitForRequest(
    (r) => r.method() === 'PATCH' && /\/api\/notes\/[^/]+$/.test(new URL(r.url()).pathname),
  );
  const body = dialog.locator('.tiptap');
  await body.click();
  expect((await titleSaved).postDataJSON()).toMatchObject({ title: 'Blur me twice' });

  await body.press('End');
  await body.pressSequentially(' and end');
  const bodySaved = page.waitForRequest(
    (r) => r.method() === 'PATCH' && /\/api\/notes\/[^/]+$/.test(new URL(r.url()).pathname),
  );
  await title.click();
  expect((await bodySaved).postDataJSON().bodyHtml).toContain('start and end');
});

test('the trash banner states the retention the instance runs with', async ({ page }) => {
  // TRASH_RETENTION_DAYS reaches the page through /api/meta; any other value
  // than Keep's week is counted.
  await page.route('**/api/meta', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), trashRetentionDays: 30 } });
  });
  await page.goto('/trash');
  await expect(page.getByText('Notes in Trash are deleted after 30 days.')).toBeVisible();
});

test("version history: Keep's list to download; restoring is an OpenKeep extra", async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Versioned', body: 'original text' });

  // Editing the note captures the state it had before the edit.
  await cardByTitle(page, 'Versioned').click();
  const editorBody = page.getByRole('dialog').locator('.tiptap');
  await editorBody.click();
  await editorBody.pressSequentially(' plus more');
  await page.waitForTimeout(900); // > 500ms debounce + request
  await page.keyboard.press('Escape');

  const openHistory = async () => {
    // The entry is reachable from the collapsed card, not only from the editor.
    await cardRootByTitle(page, 'Versioned').hover();
    await cardRootByTitle(page, 'Versioned')
      .getByRole('button', { name: 'More', exact: true })
      .click();
    await page.getByRole('menuitem', { name: 'Version history' }).click();
    return page.getByRole('dialog').filter({ hasText: 'Version history' });
  };

  // Keep's dialog: the note as it is now, then the earlier state; each downloads.
  let dialog = await openHistory();
  await expect(dialog.getByText('Current version')).toBeVisible();
  await expect(dialog.getByText('Download', { exact: true })).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: 'Restore' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Dismiss' }).click();
  await expect(dialog).toHaveCount(0);

  // With OpenKeep extras an earlier version can be restored.
  await enableExtras(context);
  await page.reload();
  dialog = await openHistory();
  await dialog.getByRole('button', { name: 'Restore' }).first().click();
  await expect(page.getByText('original text', { exact: true })).toBeVisible();
});

test('colors apply on card in light AND dark themes', async ({ page }) => {
  await composeNote(page, { title: 'Colorful', body: 'paint me' });

  await cardRootByTitle(page, 'Colorful').hover();
  await cardRootByTitle(page, 'Colorful')
    .getByRole('button', { name: 'Background options' })
    .click();
  await page.getByRole('radio', { name: 'Coral' }).click();
  await page.keyboard.press('Escape');

  const card = cardRootByTitle(page, 'Colorful').locator('> div').first();
  await expect(card).toHaveCSS('background-color', 'rgb(250, 175, 168)');

  // Switch to dark theme via the gear menu.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
  await expect(card).toHaveCSS('background-color', 'rgb(119, 23, 46)');
});

test('opening and closing a note keeps the grid scrolled where it was', async ({
  context,
  page,
}) => {
  for (let i = 0; i < 30; i++) {
    const res = await context.request.post('/api/notes', {
      data: { title: `Scroll note ${i}`, bodyHtml: `<p>body ${i}</p><p>more</p>` },
    });
    expect(res.ok(), `note create failed: ${res.status()}`).toBeTruthy();
  }
  await page.reload();
  await expect(cardByTitle(page, 'Scroll note 29')).toBeVisible();

  // Masonry measures cards asynchronously and the browser's scroll anchoring
  // reacts to every re-layout; wait for both to go quiet before the baseline.
  const scrollY = () => page.evaluate<number>('window.scrollY');
  await page.evaluate('window.scrollTo(0, 900)');
  await page.waitForFunction(`(() => {
    const h = document.documentElement.scrollHeight;
    const y = window.scrollY;
    window.__calm = window.__lastH === h && window.__lastY === y ? (window.__calm ?? 0) + 1 : 0;
    window.__lastH = h;
    window.__lastY = y;
    return window.__calm >= 20;
  })()`);

  // A card already fully in view, so Playwright's own scroll-into-view can't
  // move the page and mask the regression.
  const targetId = await page.evaluate<string | null>(`(() => {
    const hit = [...document.querySelectorAll('[data-note-id]')].find((c) => {
      const r = c.getBoundingClientRect();
      return r.top > 100 && r.bottom < window.innerHeight - 100;
    });
    return hit ? hit.dataset.noteId : null;
  })()`);
  expect(targetId).not.toBeNull();

  const before = await scrollY();
  expect(before).toBeGreaterThan(0);

  // The note lives in a search param, not a new page — the grid must not jump.
  await page.locator(`[data-note-id="${targetId}"] [data-card-open]`).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await scrollY()).toBe(before);

  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await scrollY()).toBe(before);
});

test('trashed note opens read-only with restore bar', async ({ page }) => {
  await composeNote(page, { title: 'RO in trash', body: 'locked' });
  await cardRootByTitle(page, 'RO in trash').hover();
  await cardRootByTitle(page, 'RO in trash')
    .getByRole('button', { name: 'More', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Delete note' }).click();

  await page.getByRole('link', { name: 'Trash' }).click();
  await cardByTitle(page, 'RO in trash').click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Note in Trash')).toBeVisible();
  await expect(dialog.locator('.tiptap[contenteditable="false"]')).toBeVisible();
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByText('No notes in Trash', { exact: true })).toBeVisible();
});

// App shortcuts (long-press the installed icon) are plain deep links: the
// manifest points at these URLs and the shell does the rest.
test('app shortcuts open a new note, list and drawing', async ({ page }) => {
  await page.goto('/?compose=text');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.tiptap')).toBeVisible();
  // The shortcut param is consumed by the navigation that opens the note, so
  // reloading this URL can never mint a second note.
  await expect(page).toHaveURL(/#NOTE\/[0-9a-f-]{36}/);
  await expect(page).not.toHaveURL(/compose=/);
  await page.keyboard.press('Escape');

  // An empty list opens on its "add item" affordance, as the FAB flow does.
  await page.goto('/?compose=list');
  await expect(page.getByRole('dialog').getByText('List item').first()).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/?drawing=new');
  await expect(page.locator('canvas[aria-label="Drawing"]')).toBeVisible();
});

// A new note left empty is thrown away as it closes: what is still in the
// list's debounce (400 ms) must count as words, and must be saved.
test('a new list closed right after its first words is kept', async ({ page }) => {
  await page.goto('/?compose=list');
  const dialog = page.getByRole('dialog');
  await dialog.getByText('List item').first().click();
  await expect(dialog.getByRole('textbox', { name: 'List item' })).toBeFocused();
  await page.keyboard.type('oat milk');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-note-id]').filter({ hasText: 'oat milk' })).toBeVisible();
  await expect
    .poll(async () => {
      const notes = (await (await page.request.get('/api/notes')).json()) as {
        items: { text: string }[];
      }[];
      return notes.flatMap((n) => n.items.map((i) => i.text));
    })
    .toEqual(['oat milk']);
});

test('the editor footer counts words and characters as you type', async ({ context, page }) => {
  // An OpenKeep extra: Keep has no such control.
  await enableExtras(context);
  await page.reload();
  await composeNote(page, { title: 'Counted', body: 'one two three' });
  await cardByTitle(page, 'Counted').click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('3 words · 13 characters')).toBeVisible();

  const body = dialog.locator('.tiptap');
  await body.click();
  await body.press('End');
  await body.pressSequentially(' four');
  await expect(dialog.getByText('4 words · 18 characters')).toBeVisible();
});

test('delete all notes: the typed word is the confirmation', async ({ context, page }) => {
  // Deleting every note from Settings is an OpenKeep extra.
  await enableExtras(context);
  await page.reload();
  await composeNote(page, { title: 'Doomed one', body: 'goes away' });
  await composeNote(page, { title: 'Doomed two', body: 'also goes away' });

  await page.getByRole('button', { name: 'Edit labels' }).click();
  await page.getByRole('textbox', { name: 'Create new label' }).fill('Doomed label');
  await page.getByRole('textbox', { name: 'Create new label' }).press('Enter');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('link', { name: 'Doomed label' })).toBeVisible();

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Delete all notes' }).click();

  const confirm = page.getByRole('button', { name: 'Delete forever' });
  await expect(page.getByText('2 notes you own will be deleted forever.')).toBeVisible();
  await expect(page.getByText('1 label you created will be deleted too.')).toBeVisible();
  // Armed only by the exact word — the button is not the confirmation.
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Type DELETE to confirm.').fill('delet');
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Type DELETE to confirm.').fill('DELETE');
  await expect(confirm).toBeEnabled();
  await confirm.click();

  await expect(page.getByText('2 notes deleted')).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('[data-note-id]')).toHaveCount(0);
  // The labels went with the notes: nothing left for them to organize.
  await expect(page.getByRole('link', { name: 'Doomed label' })).toHaveCount(0);

  // Past the trash, not into it.
  await page.getByRole('link', { name: 'Trash' }).click();
  await expect(page.locator('[data-note-id]')).toHaveCount(0);
});

test("by default the editor is Keep's: no markdown, Keep's formatting bar, the browser's Ctrl+F", async ({
  page,
}) => {
  await composeNote(page, { title: 'Plain Keep', body: 'start' });
  await cardByTitle(page, 'Plain Keep').click();
  const dialog = page.getByRole('dialog');
  const body = dialog.locator('.note-editor .tiptap');
  await body.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# not a heading **nor bold**');
  await expect(body.locator('h1')).toHaveCount(0);
  await expect(body.locator('strong')).toHaveCount(0);
  await expect(body).toContainText('# not a heading **nor bold**');

  // Keep's seven buttons; the markdown vocabulary waits behind OpenKeep extras.
  await dialog.getByRole('button', { name: 'Formatting options' }).click();
  for (const name of ['Heading 1', 'Heading 2', 'Normal', 'Bold', 'Italic', 'Underline']) {
    await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(dialog.getByRole('button', { name: 'Clear formatting' })).toBeVisible();
  for (const name of ['Heading 3', 'Strikethrough', 'Bulleted list', 'Insert table']) {
    await expect(dialog.getByRole('button', { name, exact: true })).toHaveCount(0);
  }

  // Ctrl+F is left to the browser: no find bar over the note.
  await body.click();
  await page.keyboard.press('Control+f');
  await expect(dialog.locator('[data-find-input]')).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('closing a note gives the page its scroll back', async ({ page }) => {
  // Tall enough for the board to scroll.
  for (const n of [1, 2, 3, 4]) {
    await composeNote(page, {
      title: `Long ${n}`,
      body: Array.from({ length: 25 }, (_, i) => `line ${i}`).join('\n'),
    });
  }
  for (let i = 0; i < 2; i++) {
    await cardByTitle(page, 'Long 1').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  // Nothing of the lock is left behind, and the page still scrolls.
  await expect
    .poll(() =>
      page.evaluate('[document.documentElement.style.overflow, document.body.style.overflow]'),
    )
    .toEqual(['', '']);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => page.evaluate('window.scrollY')).toBeGreaterThan(0);
});

test("the editor's More menu is the card's: Keep's items, extras only with the switch", async ({
  context,
  page,
}) => {
  await composeNote(page, { title: 'Menu note', body: 'text' });
  // Keep's "Copy to Google Docs" is there when the instance has a Google
  // client (the e2e API has a fake one, google-env.ts).
  const meta = (await (await context.request.get('/api/meta')).json()) as {
    oauth: { google: boolean };
  };
  const keepItems = [
    'Add label',
    'Add drawing',
    'Make a copy',
    'Show checkboxes',
    ...(meta.oauth.google ? ['Copy to Google Docs'] : []),
    'Version history',
    'Delete note',
  ];
  const extraItems = [
    // Text and a checklist in one note (R13): a text note can take checkboxes.
    'Add checkboxes',
    'Save as template',
    'Find in note',
    'Protect note',
    'Download as .md',
    'Print',
  ];
  const openEditorMenu = async () => {
    await cardByTitle(page, 'Menu note').click();
    await page.getByRole('dialog').getByRole('button', { name: 'More', exact: true }).click();
    return page.getByRole('menu');
  };

  let menu = await openEditorMenu();
  await expect(menu.getByRole('menuitem')).toHaveText(keepItems);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await enableExtras(context);
  await page.reload();
  menu = await openEditorMenu();
  await expect(menu.getByRole('menuitem')).toHaveText([
    ...keepItems.slice(0, -1),
    ...extraItems,
    'Delete note',
  ]);
  await page.keyboard.press('Escape');
});

test("menus are Keep's: the page still scrolls under one, and a click on another card opens it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 360 });
  for (const n of [1, 2]) {
    await composeNote(page, {
      title: `Menu ${n}`,
      body: Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\n'),
    });
  }
  const versionHistory = page.getByRole('menuitem', { name: 'Version history' });
  const openMenu = async () => {
    await cardRootByTitle(page, 'Menu 2').hover();
    await cardRootByTitle(page, 'Menu 2')
      .getByRole('button', { name: 'More', exact: true })
      .click();
    await expect(versionHistory).toBeVisible();
  };

  // Scrolled to the bottom, the wheel brings the page back up with the menu
  // still open: keep.google.com's menus do not lock the page.
  await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
  await openMenu();
  const before = (await page.evaluate('window.scrollY')) as number;
  expect(before).toBeGreaterThan(0);
  await page.mouse.move(1100, 200);
  await page.mouse.wheel(0, -200);
  await expect.poll(() => page.evaluate('window.scrollY')).toBeLessThan(before);
  await expect(versionHistory).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(versionHistory).toHaveCount(0);

  // A click on another card closes the menu and opens that card.
  await openMenu();
  await cardByTitle(page, 'Menu 1').click();
  await expect(versionHistory).toHaveCount(0);
  await expect(
    page.getByRole('dialog').getByRole('textbox', { name: 'Title', exact: true }),
  ).toHaveValue('Menu 1');
});

test("the composer's More menu is Keep's: label, drawing, checkboxes, a greyed-out history", async ({
  page,
}) => {
  await page.getByLabel('Take a note…').click();
  const more = page.getByRole('button', { name: 'More', exact: true });
  const menu = page.getByRole('menu');
  // With nothing written there is nothing to copy, send or delete.
  await more.click();
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Add label',
    'Add drawing',
    'Show checkboxes',
    'Version history',
  ]);
  // There is no note yet, so no history: Keep greys the item out.
  await expect(menu.getByRole('menuitem', { name: 'Version history' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  // Each line of the draft becomes an item, and back.
  await page.getByRole('textbox', { name: 'Take a note…' }).fill('eggs\nmilk');
  await more.click();
  await menu.getByRole('menuitem', { name: 'Show checkboxes' }).click();
  const items = page.getByRole('textbox', { name: 'List item' });
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toHaveText('eggs');
  await expect(items.nth(1)).toHaveText('milk');
  await more.click();
  await menu.getByRole('menuitem', { name: 'Hide checkboxes' }).click();
  await expect(items).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Take a note…' }).locator('p')).toHaveText([
    'eggs',
    'milk',
  ]);

  // "Add drawing" keeps the draft as a note and opens the drawing editor on it.
  await more.click();
  await menu.getByRole('menuitem', { name: 'Add drawing' }).click();
  await expect(page.locator('canvas[aria-label="Drawing"]')).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('milk')).toBeVisible();
});
