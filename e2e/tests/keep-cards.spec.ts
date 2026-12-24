import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  noteOnServer,
  openNoteCard,
  seedNote,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';
import { solidPng } from './png.js';

/**
 * What a card, and the note it opens, show of their words, pictures, chips and
 * links, and where a card's buttons are: measured on keep.google.com on
 * 2026-12-22 and 2026-12-23 (MATRIX CARD-03, CARD-13…CARD-18, OPEN-01, OPEN-02,
 * LIST-01, LAB-03).
 */

test.use({ viewport: { width: 1440, height: 900 } });

const p = (...lines: string[]) => lines.map((line) => `<p>${line}</p>`).join('');

async function addPictures(context: BrowserContext, id: string, sizes: [number, number][]) {
  for (const [i, [width, height]] of sizes.entries()) {
    const res = await context.request.post(`/api/notes/${id}/attachments`, {
      headers: { 'x-forwarded-for': `10.9.${(Math.random() * 255) | 0}.${i + 1}` },
      multipart: {
        file: {
          name: `${i}.png`,
          mimeType: 'image/png',
          buffer: solidPng(width, height, [40 * i, 120, 200 - 30 * i]),
        },
      },
    });
    expect(res.ok(), `${res.status()} ${await res.text()}`).toBeTruthy();
  }
}

/** The board, once every card is where it stays. */
async function board(page: Page, cards = 1) {
  await page.goto('/');
  await expect(page.locator('[data-note-id]')).toHaveCount(cards);
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('no box');
  return box;
}

test.beforeEach(async ({ context }) => {
  await signUpFreshUser(context);
});

test('CARD-03: a card cuts its words where Keep does', async ({ context, page }) => {
  await seedNote(context, { title: 'Characters', bodyHtml: p('word '.repeat(200).trim()) });
  await seedNote(context, {
    title: 'Lines',
    bodyHtml: p(...Array.from({ length: 30 }, (_, i) => `line ${i + 1}`)),
  });
  await seedNote(context, { title: `${'title '.repeat(20).trim()}` });
  await seedNote(context, {
    type: 'list',
    title: 'Rows',
    items: [
      { text: 'item '.repeat(30).trim(), checked: false, indent: 0 },
      ...Array.from({ length: 12 }, (_, i) => ({
        text: `row ${i + 2}`,
        checked: false,
        indent: 0,
      })),
      { text: 'done', checked: true, indent: 0 },
    ],
  });
  await board(page, 4);

  /** The run of a repeated word a card shows, and whether it says there is more. */
  const run = async (word: string) => {
    const texts = await page.locator('[data-note-id]').allInnerTexts();
    const found = texts.join('\n').match(new RegExp(`(?:${word}\\s?)+…?`, 'g')) ?? [];
    return found.map((text) => text.trim()).sort((a, b) => b.length - a.length)[0] ?? '';
  };
  // 400 characters of the text, 60 of a title, 65 of an item.
  for (const [word, limit] of [
    ['word', 400],
    ['title', 60],
    ['item', 65],
  ] as const) {
    const shown = await run(word);
    expect(shown, word).toMatch(/…$/);
    expect(shown.length, word).toBeLessThanOrEqual(limit + 1);
    expect(shown.length, word).toBeGreaterThan(limit - 10);
  }
  // Fourteen lines, and ten rows with a row of its own for the rest.
  const lines = cardRootByTitle(page, 'Lines');
  await expect(lines.getByText('line 14')).toBeVisible();
  await expect(lines.getByText('line 15')).toHaveCount(0);
  const rows = cardRootByTitle(page, 'Rows');
  await expect(rows.getByRole('checkbox')).toHaveCount(10);
  await expect(rows.getByText('…', { exact: true })).toBeVisible();
  await expect(rows.getByText('+1 Completed item')).toBeVisible();
});

test('CARD-13: a note that is only a picture is the picture', async ({ context, page }) => {
  const id = await seedNote(context);
  await addPictures(context, id, [[480, 360]]);
  await board(page);

  const card = page.locator(`[data-note-id="${id}"]`);
  // The picture at the card's inner width, and its two borders.
  await expect.poll(async () => (await boxOf(card)).height).toBeCloseTo((238 * 360) / 480 + 2, 0);
  expect((await boxOf(card)).width).toBe(240);

  // The toolbar slides over the picture's foot.
  const more = card.getByRole('button', { name: 'More', exact: true });
  await card.hover();
  await expect(more).toHaveCSS('opacity', '0.71');
  const [face, button] = [await boxOf(card), await boxOf(more)];
  expect(button.y + button.height).toBeLessThanOrEqual(face.y + face.height);
  expect(button.y).toBeGreaterThan(face.y + face.height - 42);
});

test('CARD-14: pictures stand in rows of three at most, the short row first', async ({
  context,
  page,
}) => {
  const id = await seedNote(context, { title: 'Album' });
  await addPictures(context, id, [
    [300, 200],
    [200, 200],
    [200, 300],
    [300, 200],
    [200, 200],
    [400, 200],
    [200, 200],
  ]);
  await board(page);

  const rowsOf = async (where: Locator) => {
    const boxes = await where.locator('img[alt^="Image"]').evaluateAll((els) =>
      els.map((el) => {
        const r = (
          el as unknown as { getBoundingClientRect: () => DOMBox }
        ).getBoundingClientRect();
        return { x: r.x, y: Math.round(r.y), right: r.x + r.width, height: Math.round(r.height) };
      }),
    );
    const rows = new Map<number, typeof boxes>();
    for (const box of boxes) rows.set(box.y, [...(rows.get(box.y) ?? []), box]);
    return [...rows.values()];
  };
  interface DOMBox {
    x: number;
    y: number;
    width: number;
    height: number;
  }

  // A card shows six; the note all seven, one above two rows of three.
  const card = cardRootByTitle(page, 'Album');
  await expect.poll(async () => (await rowsOf(card)).map((row) => row.length)).toEqual([3, 3]);
  await openNoteCard(page, 'Album');
  const dialog = await settledEditor(page);
  await expect.poll(async () => (await rowsOf(dialog)).map((row) => row.length)).toEqual([1, 3, 3]);

  const frame = await boxOf(dialog);
  for (const row of await rowsOf(dialog)) {
    // Each row fills the width, its pictures at one height.
    expect(Math.min(...row.map((box) => box.x)) - frame.x).toBeLessThan(2);
    expect(frame.x + frame.width - Math.max(...row.map((box) => box.right))).toBeLessThan(2);
    expect(new Set(row.map((box) => box.height)).size).toBe(1);
  }
});

test('CARD-16: a card shows two labels and counts the rest; the note shows them all', async ({
  context,
  page,
}) => {
  const id = await seedNote(context, { title: 'Chips', bodyHtml: p('words') });
  for (const name of ['delta', 'alpha', 'charlie', 'bravo']) {
    const res = await context.request.post('/api/labels', { data: { name } });
    const label = (await res.json()) as { id: string };
    await context.request.put(`/api/notes/${id}/labels/${label.id}`);
  }
  await board(page);

  const chips = (where: Locator) =>
    where
      .locator('[data-label-chip]')
      .evaluateAll((els) => els.map((el) => el.textContent?.trim()));
  const card = cardRootByTitle(page, 'Chips');
  await expect.poll(() => chips(card)).toEqual(['alpha', 'bravo']);
  await expect(card.getByText('+2', { exact: true })).toBeVisible();

  await openNoteCard(page, 'Chips');
  const dialog = await settledEditor(page);
  await expect.poll(() => chips(dialog)).toEqual(['alpha', 'bravo', 'charlie', 'delta']);
  // The stamp closes the row of the chips.
  const last = await boxOf(dialog.locator('[data-label-chip]').last());
  const stamp = await boxOf(dialog.getByText(/^Edited /));
  expect(stamp.x).toBeGreaterThan(last.x + last.width);
  expect(Math.abs(stamp.y + stamp.height / 2 - (last.y + last.height / 2))).toBeLessThan(8);
});

test('CARD-16: a long label is cut where its chip fills the row', async ({ context, page }) => {
  const id = await seedNote(context, { title: 'Chips' });
  const name = 'a label with a name far too long for a card';
  const made = await context.request.post('/api/labels', { data: { name } });
  await context.request.put(
    `/api/notes/${id}/labels/${((await made.json()) as { id: string }).id}`,
  );
  await board(page);
  const card = cardRootByTitle(page, 'Chips');
  const chip = await boxOf(card.locator('[data-label-chip]'));
  // 240px less its borders and the row's 10px sides; the 6px after a chip do not count.
  expect(chip.width).toBe(218);
  expect(chip.x - (await boxOf(card)).x).toBe(11);
});

test('CARD-18: a note with nothing in it is a blank card; opened in the Trash it says so', async ({
  context,
  page,
}) => {
  const id = await seedNote(context);
  await board(page);
  const card = page.locator(`[data-note-id="${id}"]`);
  await expect(card).toHaveText('');
  expect((await boxOf(card)).height).toBe(104);

  await context.request.post(`/api/notes/${id}/trash`);
  await page.goto('/#trash');
  await expect(card).toHaveText('');
  await card.getByRole('button', { name: 'Open note' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Empty note')).toBeVisible();
  // Nothing can be typed there, so no field asks for it.
  await expect(dialog.getByLabel('Title')).toHaveAttribute('placeholder', '');
});

test.describe('CARD-17: link previews', () => {
  const SITES = ['one', 'two', 'three', 'four', 'five'].map((name) => `https://${name}.example/`);

  test.beforeEach(async ({ page }) => {
    // The server's own fetch has nowhere to go here.
    await page.route('**/api/link-previews*', (route) => {
      const url = new URL(route.request().url()).searchParams.get('url') ?? '';
      const name = new URL(url).hostname.split('.')[0];
      return route.fulfill({
        json: {
          url,
          status: 'ok',
          title: `Site ${name}`,
          description: null,
          siteName: null,
          faviconUrl: null,
          imageUrl: null,
        },
      });
    });
  });

  test('a card has a tile for each address, three and a count', async ({ context, page }) => {
    await seedNote(context, { title: 'Many', bodyHtml: p('Read later', ...SITES) });
    await seedNote(context, { title: 'One', bodyHtml: p(`see ${SITES[0]} today`) });
    await board(page, 2);

    const many = cardRootByTitle(page, 'Many');
    await expect(many.getByText('Site three')).toBeVisible();
    await expect(many.getByText('Site four')).toHaveCount(0);
    await expect(many.getByText('+ 2 MORE')).toBeVisible();
    // A tile lies under the card's toolbar, 57px high with its rule.
    const one = cardRootByTitle(page, 'One');
    await expect(one.getByText('Site one')).toBeVisible();
    await one.hover();
    const toolbar = await boxOf(one.getByRole('button', { name: 'More', exact: true }));
    const title = await boxOf(one.getByText('Site one'));
    expect(title.y).toBeGreaterThan(toolbar.y + toolbar.height);
  });

  test('one that is taken off stays off, and Undo brings it back', async ({ context, page }) => {
    test.setTimeout(60_000);
    const id = await seedNote(context, { title: 'Links', bodyHtml: p('Read later', ...SITES) });
    const editedAt = async () => {
      const res = await context.request.get(`/api/notes/${id}`);
      return ((await res.json()) as { updatedAt: string }).updatedAt;
    };
    const before = await editedAt();
    await board(page);
    await openNoteCard(page, 'Links');
    const dialog = await settledEditor(page);
    const links = dialog.getByRole('link', { name: /^Link preview/ });
    await expect(links).toHaveCount(3);
    await dialog.getByRole('button', { name: '+ 2 MORE' }).click();
    await expect(links).toHaveCount(5);
    // The first of the ones it brought out has the focus.
    await expect(links.nth(3)).toBeFocused();

    await dialog.getByRole('button', { name: 'Link preview options' }).first().click();
    await page.getByRole('menuitem', { name: 'Remove', exact: true }).click();
    await expect(links).toHaveCount(4);
    await expect(links.first()).toHaveAccessibleName('Link preview : Site two - two.example');
    await page.locator('[data-snackbars]').getByRole('button', { name: 'Undo' }).click();
    await expect(links).toHaveCount(5);

    const saved = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().endsWith(`/api/notes/${id}`),
    );
    await dialog.getByRole('button', { name: 'Remove All' }).click();
    await expect(links).toHaveCount(0);
    expect((await saved).ok()).toBeTruthy();
    await page.reload();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Read later')).toBeVisible();
    await expect(links).toHaveCount(0);
    // Nobody wrote anything: the note keeps its date.
    expect(await editedAt()).toBe(before);
  });
});

test('OPEN-01: a long note takes the window less 90px, and all of it scrolls together', async ({
  context,
  page,
}) => {
  const id = await seedNote(context, {
    title: 'Long',
    bodyHtml: p(...Array.from({ length: 60 }, (_, i) => `line ${i + 1}`)),
  });
  await board(page);
  await openNoteCard(page, 'Long');
  const dialog = await settledEditor(page);
  await expect.poll(() => boxOf(dialog)).toEqual({ x: 420, y: 46, width: 600, height: 810 });

  // The toolbar casts a shadow for as long as there is more under it.
  const lifted = () =>
    dialog.getByRole('button', { name: 'Close', exact: true }).evaluate((el) => {
      const win = globalThis as unknown as {
        getComputedStyle: (e: unknown) => { boxShadow: string };
      };
      let node = el as unknown as { parentElement: typeof node | null } | null;
      while (node) {
        if (win.getComputedStyle(node).boxShadow !== 'none') return true;
        node = node.parentElement;
        if (
          node &&
          (node as unknown as { getAttribute: (n: string) => string }).getAttribute('role') ===
            'dialog'
        )
          return false;
      }
      return false;
    });
  await expect.poll(lifted).toBe(true);
  const title = dialog.getByRole('textbox', { name: 'Title', exact: true });
  const top = (await boxOf(title)).y;
  await dialog.getByText('line 5', { exact: true }).hover();
  await page.mouse.wheel(0, 3000);
  await expect.poll(async () => (await boxOf(title)).y).toBeLessThan(top - 500);
  const last = dialog.getByText('line 60', { exact: true });
  await expect(last).toBeInViewport();
  await expect.poll(lifted).toBe(false);

  // Writing at the foot, and the save that follows, leave the reader there.
  await last.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' and on');
  await expect.poll(() => noteOnServer(context, id)).toContain('line 60 and on');
  await expect(dialog.getByText('line 60 and on', { exact: true })).toBeInViewport();
  expect((await boxOf(title)).y).toBeLessThan(top - 500);
  await expect(cardByTitle(page, 'Long')).toHaveCount(0);
});

test('LIST-01: in the list the buttons of a card stand 50px apart, in the grid 40', async ({
  context,
  page,
}) => {
  await seedNote(context, { title: 'Row', bodyHtml: p('text') });
  for (const [viewMode, width, apart, pin] of [
    ['grid', 240, 40, 25],
    ['list', 600, 50, 30],
  ] as const) {
    await context.request.patch('/api/settings', { data: { viewMode } });
    await board(page);
    const card = cardRootByTitle(page, 'Row');
    await card.hover();
    const box = await boxOf(card);
    expect(box.width).toBe(width);
    const middle = async (name: string) => {
      const button = await boxOf(card.getByRole('button', { name, exact: true }));
      return button.x + button.width / 2;
    };
    expect((await middle('Remind me')) - (await middle('Background options'))).toBe(apart);
    expect((await middle('Collaborator')) - (await middle('Remind me'))).toBe(apart);
    expect(box.x + box.width - (await middle('Pin')), `the pin in the ${viewMode}`).toBe(pin);
  }
});

test('LAB-03: the label panel of a card leaves the page where it was', async ({
  context,
  page,
}) => {
  const lines = Array.from({ length: 9 }, (_, i) => `line ${i + 1}`);
  for (let i = 1; i <= 16; i++) {
    await seedNote(context, { title: `Note ${i}`, bodyHtml: p(...lines) });
  }
  await context.request.post('/api/labels', { data: { name: 'Home' } });
  await board(page, 16);
  const scrolled = () => page.evaluate<number>('window.scrollY');
  await page.mouse.move(1000, 600);
  await page.mouse.wheel(0, 300);
  await expect.poll(scrolled).toBeGreaterThan(250);
  // A card whose foot is on the screen.
  const card = cardRootByTitle(page, 'Note 8');
  await card.hover({ position: { x: 120, y: 60 } });
  const more = card.getByRole('button', { name: 'More', exact: true });
  await expect(more).toBeInViewport();
  const before = await scrolled();
  await more.click();
  await page.getByRole('menuitem', { name: 'Add label' }).click();
  await expect(page.getByRole('textbox', { name: 'Enter label name' })).toBeFocused();
  expect(await scrolled()).toBe(before);
});
