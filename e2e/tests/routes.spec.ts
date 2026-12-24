import { randomUUID } from 'node:crypto';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { cardByTitle, openNoteCard, signUpFreshUser } from './helpers.js';

/**
 * EDIT-07: the address bar follows keep.google.com. Views live in the fragment
 * (`/#home`, `#archive`, `#label/<name>`, `#search/text%253D<q>`), an open note is
 * `#NOTE/<id>` or `#LIST/<id>` on a history entry of its own, and the account
 * prefix `/u/0/` works the same. Old OpenKeep addresses are rewritten in place.
 */

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

async function seedNote(
  context: BrowserContext,
  title: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const id = randomUUID();
  const res = await context.request.post('/api/notes', {
    data: {
      id,
      type: 'text',
      title,
      bodyHtml: '<p>body</p>',
      items: [],
      pinned: false,
      color: 'default',
      background: 'none',
      ...extra,
    },
  });
  expect(res.ok(), `seed failed: ${res.status()}`).toBeTruthy();
  return id;
}

const seedList = (context: BrowserContext, title: string) =>
  seedNote(context, title, {
    type: 'list',
    bodyHtml: '',
    items: [{ id: randomUUID(), text: 'milk', checked: false }],
  });

async function seedLabel(context: BrowserContext, name: string, parentId?: string) {
  const res = await context.request.post('/api/labels', { data: { name, parentId } });
  expect(res.ok(), `label failed: ${res.status()}`).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

/** The part of the address after the origin, as the browser holds it. */
const address = (page: Page) =>
  page.evaluate<string>('location.pathname + location.search + location.hash');
const entries = (page: Page) => page.evaluate<number>('history.length');

let email = '';
test.beforeEach(async ({ context }) => {
  email = await signUpFreshUser(context);
});

test('every view writes its own fragment, and the first load stays on /', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  expect(await address(page)).toBe('/');

  await page.getByRole('link', { name: 'Reminders' }).click();
  await expect(page).toHaveURL(/\/#reminders$/);
  await page.getByRole('link', { name: 'Archive' }).click();
  await expect(page).toHaveURL(/\/#archive$/);
  await page.getByRole('link', { name: 'Trash' }).click();
  await expect(page).toHaveURL(/\/#trash$/);
  await page.getByRole('link', { name: 'Notes' }).click();
  await expect(page).toHaveURL(/\/#home$/);
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('PAGE-05: the Help Center’s typed addresses open their views', async ({ page }) => {
  // keep.google.com/#home, #reminders, #archive, #trash (screen-reader guide, 16914649).
  for (const [fragment, link] of [
    ['#reminders', 'Reminders'],
    ['#archive', 'Archive'],
    ['#trash', 'Trash'],
    ['#home', 'Notes'],
  ] as const) {
    await page.goto(`/${fragment}`);
    await expect(page.getByRole('link', { name: link, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await address(page)).toBe(`/${fragment}`);
  }
});

test('links carry the fragment, so a new tab opens on the same view', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Archive' })).toHaveAttribute('href', '/#archive');
  await expect(page.getByRole('link', { name: 'Trash' })).toHaveAttribute('href', '/#trash');
});

test('labels, nested labels and names with spaces and accents round-trip', async ({
  context,
  page,
}) => {
  const work = await seedLabel(context, 'Work');
  await seedLabel(context, 'Clients', work);
  await seedLabel(context, 'Café com leite');
  await seedLabel(context, 'okp teste');
  await page.goto('/');

  await page.getByRole('link', { name: 'Work', exact: true }).click();
  await expect(page).toHaveURL(/\/#label\/Work$/);
  await page.getByRole('link', { name: 'Clients', exact: true }).click();
  await expect(page).toHaveURL(/\/#label\/Work\/Clients$/);
  await page.getByRole('link', { name: 'okp teste' }).click();
  expect(await address(page)).toBe('/#label/okp%20teste');
  await page.getByRole('link', { name: 'Café com leite' }).click();
  expect(await address(page)).toBe('/#label/Caf%C3%A9%20com%20leite');

  // Typed addresses open the same views, over a reload too.
  await page.goto('/#label/Work/Clients');
  await expect(page.getByRole('link', { name: 'Clients', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.goto('/#label/Caf%C3%A9%20com%20leite');
  await expect(page.getByRole('link', { name: 'Café com leite' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.reload();
  await expect(page.getByRole('link', { name: 'Café com leite' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('the search screen and its filters live in #search, written as Keep writes them', async ({
  context,
  page,
}) => {
  await seedNote(context, 'Queijo coalho');
  await seedList(context, 'Compras');
  // A recipe: one of the Things ("Food").
  await seedNote(context, 'Pizza night', { bodyHtml: '<p>recipe: flour, cheese and tomato</p>' });
  await seedNote(context, 'Tax forms', { bodyHtml: '<p>file before April</p>' });
  await page.goto('/');
  const box = page.getByRole('textbox', { name: 'Search' });

  await box.click();
  await expect(page).toHaveURL(/\/#search$/);
  await box.fill('queijo');
  await expect(page).toHaveURL(/\/#search\/text%253Dqueijo$/);
  await expect(cardByTitle(page, 'Queijo coalho')).toBeVisible();
  await expect(cardByTitle(page, 'Compras')).toHaveCount(0);

  // Byte for byte as keep.google.com (search-encoding-2026-12-19.json).
  for (const [typed, fragment] of [
    ['queijo fresco', 'text%253Dqueijo%252Cfresco'],
    ['ação', 'text%253Da%2525C3%2525A7%2525C3%2525A3o'],
    ['50%', 'text%253D50%252525'],
    ['a&b', 'text%253Da%252526b'],
    ['c#', 'text%253Dc%252523'],
    ['a/b', 'text%253Da%25252Fb'],
    ['a+b', 'text%253Da%25252Bb'],
  ] as const) {
    await box.fill(typed);
    await expect.poll(() => address(page)).toBe(`/#search/${fragment}`);
  }

  // The punctuation survives a reload.
  await box.fill('queijo & ação = 100%');
  await expect(page).toHaveURL(/\/#search\/text%253D/);
  const typed = await address(page);
  await page.reload();
  expect(await address(page)).toBe(typed);
  await expect(page.getByRole('textbox', { name: 'Search' })).toHaveValue('queijo & ação = 100%');

  // Keep's own spellings load, single-encoded ones too.
  for (const spelling of ['/#search/text%253Dqueijo', '/#search/text%3Dqueijo']) {
    await page.goto(spelling);
    await expect(page.getByRole('textbox', { name: 'Search' })).toHaveValue('queijo');
    await expect(cardByTitle(page, 'Queijo coalho')).toBeVisible();
  }
  await page.goto('/#search/list');
  await expect(cardByTitle(page, 'Compras')).toBeVisible();
  await expect(cardByTitle(page, 'Queijo coalho')).toHaveCount(0);
  await page.goto('/#search/image');
  await expect(cardByTitle(page, 'Compras')).toHaveCount(0);
  await page.goto('/#search/categories%253DFOOD');
  await expect(cardByTitle(page, 'Pizza night')).toBeVisible();
  // Cheese is food too; a tax form is not.
  await expect(cardByTitle(page, 'Tax forms')).toHaveCount(0);
  // The box alone says what is filtering, as on Keep.
  await expect(page.getByRole('textbox', { name: 'Search', exact: true })).toHaveAttribute(
    'placeholder',
    'Search within "Food"',
  );
});

test('the type and Things tiles write Keep’s fragment; text goes first', async ({
  context,
  page,
}) => {
  await seedList(context, 'Compras');
  await seedNote(context, 'Pizza night', { bodyHtml: '<p>recipe: flour, cheese and tomato</p>' });
  await page.goto('/');
  const box = page.getByRole('textbox', { name: 'Search' });

  await box.click();
  await page.getByRole('region', { name: 'Things' }).getByRole('button', { name: 'Food' }).click();
  await expect.poll(() => address(page)).toBe('/#search/categories%253DFOOD');
  await expect(cardByTitle(page, 'Pizza night')).toBeVisible();

  await page.goto('/#search');
  await page.getByRole('region', { name: 'Types' }).getByRole('button', { name: 'Lists' }).click();
  await expect.poll(() => address(page)).toBe('/#search/list');
  await expect(cardByTitle(page, 'Compras')).toBeVisible();
  // A tile first, then text: Keep still writes the text first.
  await box.fill('a b');
  await expect.poll(() => address(page)).toBe('/#search/text%253Da%252Cb%2526list');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Search' })).toHaveValue('a b');
  await expect(box).toHaveAttribute('placeholder', 'Search within "Lists"');
});

test('a text note opens as #NOTE/<id>, a list as #LIST/<id>', async ({ context, page }) => {
  const text = await seedNote(context, 'Plain note');
  const list = await seedList(context, 'Shopping');
  await page.goto('/');

  await openNoteCard(page, 'Plain note');
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await address(page)).toBe(`/#NOTE/${text}`);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await openNoteCard(page, 'Shopping');
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await address(page)).toBe(`/#LIST/${list}`);
});

test('Back closes the editor on the view it came from; Forward reopens it', async ({
  context,
  page,
}) => {
  const id = await seedNote(context, 'History note');
  await page.goto('/');
  await page.getByRole('link', { name: 'Archive' }).click();
  await page.getByRole('link', { name: 'Notes' }).click();
  await expect(page).toHaveURL(/\/#home$/);

  await openNoteCard(page, 'History note');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/#NOTE/${id}$`));

  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/#home$/);
  await expect(cardByTitle(page, 'History note')).toBeVisible();

  await page.goForward();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/#NOTE/${id}$`));
});

test('a note opened from the bare first-load address leaves #home behind', async ({
  context,
  page,
}) => {
  await seedNote(context, 'First load');
  await page.goto('/');
  await openNoteCard(page, 'First load');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/#home$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Close and Escape push the view underneath, as Keep does; Back reopens the note', async ({
  context,
  page,
}) => {
  const id = await seedNote(context, 'Tidy history');
  await page.goto('/');
  await page.getByRole('link', { name: 'Archive' }).click();
  await page.getByRole('link', { name: 'Notes' }).click();
  await expect(page).toHaveURL(/\/#home$/);

  // close-reload-filters-2026-12-19.json: #home (n) → #NOTE (n+1) → #home (n+2).
  for (const how of ['Close', 'Escape'] as const) {
    const start = await entries(page);
    await openNoteCard(page, 'Tidy history');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/#NOTE/${id}$`));
    expect(await entries(page)).toBe(start + 1);

    if (how === 'Escape') await page.keyboard.press('Escape');
    else await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/#home$/);
    expect(await entries(page)).toBe(start + 2);

    // Nothing ahead: Forward stays put.
    await page.goForward();
    await expect(page).toHaveURL(/\/#home$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Back reopens the note; closing again replaces what was ahead.
    await page.goBack();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/#NOTE/${id}$`));
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/#home$/);
    expect(await entries(page)).toBe(start + 2);
  }
});

test('reloading keeps the editor open; closing it lands on the view underneath', async ({
  context,
  page,
}) => {
  const id = await seedNote(context, 'Reload me');
  await page.goto('/');
  await page.getByRole('link', { name: 'Archive' }).click();
  await expect(page).toHaveURL(/\/#archive$/);

  // The note is not archived, so open it from Notes and come back to archive
  // another way: here the view under the editor is Notes.
  await page.getByRole('link', { name: 'Notes' }).click();
  await openNoteCard(page, 'Reload me');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/#NOTE/${id}$`));
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/#home$/);
});

test('a note opened over Archive closes onto Archive, also after a reload', async ({
  context,
  page,
}) => {
  const id = await seedNote(context, 'Archived one');
  const archived = await context.request.patch(`/api/notes/${id}/state`, {
    data: { archived: true },
  });
  expect(archived.ok()).toBeTruthy();
  await page.goto('/');
  await page.getByRole('link', { name: 'Archive' }).click();
  await openNoteCard(page, 'Archived one');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/#NOTE/${id}$`));

  await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/#archive$/);
  await expect(cardByTitle(page, 'Archived one')).toBeVisible();
});

test('a typed #NOTE/<id> opens over Notes; Escape lands on #home', async ({ context, page }) => {
  const text = await seedNote(context, 'Typed note');
  const list = await seedList(context, 'Typed list');

  await page.goto(`/#NOTE/${text}`);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Typed note');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/#home$/);
  await expect(cardByTitle(page, 'Typed note')).toBeVisible();

  // A list typed as NOTE is written as LIST once the note is known.
  await page.goto(`/#NOTE/${list}`);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect.poll(() => address(page)).toBe(`/#LIST/${list}`);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/#home$/);

  await page.goto(`/#LIST/${list}`);
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('an unknown note id, an unknown fragment and somebody else’s note show the board as typed', async ({
  browser,
  context,
  page,
}) => {
  await seedNote(context, 'Mine');
  const stranger = randomUUID();
  await page.goto(`/#NOTE/${stranger}`);
  await expect(cardByTitle(page, 'Mine')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await address(page)).toBe(`/#NOTE/${stranger}`);

  await page.goto('/#nothing-here');
  await expect(cardByTitle(page, 'Mine')).toBeVisible();
  expect(await address(page)).toBe('/#nothing-here');
  // Notes still goes home from there.
  await page.getByRole('link', { name: 'Archive' }).click();
  await page.getByRole('link', { name: 'Notes' }).click();
  await expect(page).toHaveURL(/\/#home$/);

  // A note this account cannot see behaves like one that does not exist.
  const mine = await seedNote(context, 'Private');
  const other = await browser.newContext();
  try {
    await signUpFreshUser(other, 'Other');
    const otherPage = await other.newPage();
    await otherPage.goto(`/#NOTE/${mine}`);
    await expect(otherPage.getByLabel('Take a note…')).toBeVisible();
    await expect(otherPage.getByRole('dialog')).toHaveCount(0);
    expect(await address(otherPage)).toBe(`/#NOTE/${mine}`);
  } finally {
    await other.close();
  }
});

test('the account prefix /u/0/ works like the bare address', async ({ context, page }) => {
  const id = await seedNote(context, 'Prefixed');
  await page.goto('/u/0/#home');
  await expect(cardByTitle(page, 'Prefixed')).toBeVisible();

  await page.getByRole('link', { name: 'Archive' }).click();
  expect(await address(page)).toBe('/u/0/#archive');
  await page.getByRole('link', { name: 'Notes' }).click();
  await openNoteCard(page, 'Prefixed');
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await address(page)).toBe(`/u/0/#NOTE/${id}`);
  await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goto('/u/0/');
  await expect(cardByTitle(page, 'Prefixed')).toBeVisible();
  await page.goto('/u/0/#search/text%253Dprefixed');
  await expect(page.getByRole('textbox', { name: 'Search' })).toHaveValue('prefixed');
});

test.describe('old OpenKeep addresses are rewritten in place', () => {
  test('/?note=<id> and /archive?note=<id>', async ({ context, page }) => {
    const id = await seedNote(context, 'Legacy');
    await context.request.patch(`/api/notes/${id}/state`, { data: { archived: true } });
    await page.goto('about:blank');
    await page.goto(`/?note=${id}`);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/#NOTE/${id}$`));
    // No extra entry: Back leaves the app for the page before it.
    await page.goBack();
    expect(page.url()).toBe('about:blank');

    await page.goto(`/archive?note=${id}`);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/#NOTE/${id}$`));
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/#archive$/);
  });

  test('views, labels and searches', async ({ context, page }) => {
    const work = await seedLabel(context, 'Work');
    await seedLabel(context, 'Clients', work);
    await page.goto('about:blank');

    for (const [old, now] of [
      ['/archive', '/#archive'],
      ['/trash', '/#trash'],
      ['/reminders', '/#reminders'],
      ['/label/Work/Clients', '/#label/Work/Clients'],
      ['/search?q=milk', '/#search/text%253Dmilk'],
      ['/search?type=list', '/#search/list'],
      ['/search', '/#search'],
    ] as const) {
      await page.goto(old);
      await expect(page.getByRole('textbox', { name: 'Search' })).toBeVisible();
      await expect.poll(() => address(page)).toBe(now);
    }
    await page.goBack();
    // Every goto above was one entry; the rewrites added none.
    expect(await entries(page)).toBeLessThanOrEqual(8);
  });

  test('a note you cannot see shows the board', async ({ page }) => {
    await page.goto(`/?note=${randomUUID()}`);
    await expect(page.getByLabel('Take a note…')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('signing in brings a visitor back to the note they were sent to', async ({
    browser,
    context,
  }) => {
    const id = await seedNote(context, 'After login');
    const guest = await browser.newContext();
    try {
      const guestPage = await guest.newPage();
      await guestPage.goto(`/#NOTE/${id}`);
      await expect(guestPage).toHaveURL(/\/login\?/);
      await guestPage.getByLabel('Email').fill(email);
      await guestPage.getByLabel('Password').fill('password-123');
      await guestPage.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(guestPage.getByRole('dialog')).toBeVisible();
      await expect(guestPage).toHaveURL(new RegExp(`/#NOTE/${id}$`));
    } finally {
      await guest.close();
    }
  });
});

test('the editor still opens from the other entry points', async ({ context, page }) => {
  // The app-shortcut address (`?compose=`) opens a new note in the editor.
  await page.goto('/?compose=text');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#NOTE/${UUID}$`));
  expect(await address(page)).not.toContain('compose');
  void context;
});
