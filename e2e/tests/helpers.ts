import { randomUUID } from 'node:crypto';
import { TIP_IDS } from '@openkeep/shared';
import type { BrowserContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';

/**
 * Creates a fresh account through the API. The context's request client
 * shares the cookie jar with the browser, so the session applies immediately.
 *
 * Keep's one-time tips (the dark-theme card on the board, the band in a list
 * note) are dismissed up front so they stay out of what other tests measure;
 * pass `{ tips: true }` to keep them, as the tips' own tests do.
 */
export async function signUpFreshUser(
  context: BrowserContext,
  name = 'E2E User',
  { tips = false }: { tips?: boolean } = {},
): Promise<string> {
  const email = `e2e-${randomUUID().slice(0, 13)}@example.com`;
  const res = await context.request.post('/api/auth/sign-up/email', {
    data: { email, password: 'password-123', name },
    // Unique client IP per signup: keeps the 10/min/IP auth rate limit out of
    // test runs (trustProxy honors X-Forwarded-For in dev).
    headers: {
      'x-forwarded-for': `10.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}.${(Math.random() * 254 + 1) | 0}`,
    },
  });
  expect(res.ok(), `sign-up failed: ${res.status()}`).toBeTruthy();
  if (!tips) {
    const dismissed = await context.request.patch('/api/settings', {
      data: { dismissedTips: [...TIP_IDS] },
    });
    expect(dismissed.ok(), `dismissing tips failed: ${dismissed.status()}`).toBeTruthy();
  }
  return email;
}

/**
 * Turns on the account's "OpenKeep extras" — the features Keep does not have
 * (markdown, templates, sort, protection, print, …) stay out of the default
 * experience until then. Call it after signing up and before the page loads,
 * so the settings the app fetches already carry it.
 */
export async function enableExtras(context: BrowserContext): Promise<void> {
  const res = await context.request.patch('/api/settings', { data: { openkeepExtras: true } });
  expect(res.ok(), `enabling extras failed: ${res.status()}`).toBeTruthy();
}

interface NewNote {
  type?: 'text' | 'list';
  title?: string;
  bodyHtml?: string;
  items?: { text: string; checked?: boolean; indent?: number }[];
}

/** Creates a note through the API and gives its id. */
export async function seedNote(
  context: BrowserContext,
  { type = 'text', title = '', bodyHtml, items }: NewNote = {},
): Promise<string> {
  const res = await context.request.post('/api/notes', {
    data: {
      type,
      title,
      bodyHtml,
      items: items?.map((item) => ({ checked: false, indent: 0, ...item })),
    },
  });
  expect(res.ok(), `creating a note failed: ${res.status()} ${await res.text()}`).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

/** The note as the server has it: its type, its text and its items, `>` for indented and `*` for ticked. */
export async function noteOnServer(context: BrowserContext, id: string): Promise<string> {
  const res = await context.request.get(`/api/notes/${id}`);
  // Its card shows before the server has it: a poll goes on asking.
  if (!res.ok()) return `HTTP ${res.status()}`;
  const note = (await res.json()) as {
    type: string;
    bodyHtml: string;
    items: { text: string; checked: boolean; indent: number }[];
  };
  const items = note.items.map((i) => `${i.indent ? '>' : ''}${i.checked ? '*' : ''}${i.text}`);
  return [note.type, note.bodyHtml, ...items].filter((part) => part !== '').join(' | ');
}

/**
 * Create a note through the composer, waiting until the card appears.
 *
 * The title is typed key by key rather than `fill()`ed, and then read back
 * *after* the body has been typed. Both halves of that are load-flakiness
 * lessons: the composer keeps its title in React state (the body it reads off
 * the editor instance at save time), and a full-suite run occasionally
 * committed a note whose POST carried `"title": ""` while the body was intact —
 * the typed value had never reached state. Typing produces one event per
 * character instead of one bulk insert, and since the field is controlled, a
 * value that survives the render the body triggers is a value state agrees
 * with. Assert it here and a lost title fails loudly, before a note exists.
 */
export async function composeNote(page: Page, { title, body }: { title?: string; body?: string }) {
  await page.getByLabel('Take a note…').click();
  const titleField = page.getByLabel('Title', { exact: true });
  if (title) {
    await titleField.click();
    await titleField.pressSequentially(title);
  }
  if (body) await page.getByRole('textbox', { name: 'Take a note…' }).fill(body);
  if (title) {
    try {
      await expect(titleField).toHaveValue(title);
    } catch (err) {
      // Three explanations were tried and refuted for the lost title (React
      // dropping a controlled input's update, the composer stealing focus into
      // the body as it expands, and the plain sequence under CPU load — see the
      // commit that added this). So if it happens again, capture what tells the
      // rest apart: where the keystrokes went, and whether the draft mirror —
      // written from the same React state the save reads — ever saw the title.
      // Evaluated as source text: this package has no DOM lib (the a11y spec's
      // animation guard is written the same way).
      const active = await page.evaluate<string>(
        `(() => { const el = document.activeElement; return el.tagName + ':' + (el.getAttribute('aria-label') || ''); })()`,
      );
      const mirrored = await page.evaluate<string>(
        `Object.entries(localStorage).filter(([k]) => k.startsWith('openkeep:draft:unmade:')).map(([, v]) => v).join() || 'none'`,
      );
      throw new Error(
        `composeNote("${title}"): the title never came back from state — ` +
          `focus: ${active}, mirrored draft: ${mirrored}\n${String(err)}`,
      );
    }
  }
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
  if (!title) return;

  try {
    await expect(cardByTitle(page, title)).toBeVisible();
  } catch (err) {
    /**
     * A missing card looks the same whatever went wrong, so say which: the
     * composer refusing to commit leaves itself open, one that read its draft
     * as empty says so in a snackbar, and a note committed under the wrong name
     * shows up among the cards. That last one is how the title loss above was
     * found — the board held a card whose whole text was the body.
     */
    const discarded = await page
      .getByText('Empty note discarded')
      .isVisible()
      .catch(() => false);
    const composerStillOpen = await page
      .getByLabel('Title', { exact: true })
      .isVisible()
      .catch(() => false);
    // And what the board does hold: a note created without its title (a typed
    // value the app never committed) is a card that exists under another name,
    // which a missing locator alone cannot tell from no card at all.
    const cards = await page
      .locator('[data-note-id]')
      .allInnerTexts()
      .catch(() => []);
    throw new Error(
      `composeNote("${title}"): the card never appeared — ` +
        `discard snackbar: ${discarded}, composer still open: ${composerStillOpen}, ` +
        `cards on the board: ${JSON.stringify(cards)}\n${String(err)}`,
    );
  }
}

/**
 * A card's open control: the button named by the note's title that opens it
 * (Enter, a click on the card's content). It holds no content of its own — the
 * text, boxes and toolbar are its siblings — so read a card through
 * `cardRootByTitle`.
 */
export function cardByTitle(page: Page, title: string) {
  return page.getByRole('button', { name: title, exact: true });
}

/**
 * Opens a note by clicking its card on the title. A plain `.click()` on the
 * open control aims at the card's middle, which on a card with a completed
 * toggle, file chips or a reminder can be a control of its own (as in Keep);
 * a fixed point near the top is no better, since a recording's player sits
 * above the title. The click goes to the open control, where the title shows
 * through; a card without a visible title is clicked near its top left. The
 * card and its title are read until they hold still: from a board that is still
 * taking its places the point would be another card's.
 */
export async function openNoteCard(page: Page, title: string) {
  const open = cardByTitle(page, title);
  await expect(open).toBeVisible();
  const heading = cardRootByTitle(page, title).getByText(title, { exact: true }).first();
  const read = async () => ({
    card: await open.boundingBox(),
    text: (await heading.isVisible()) ? await heading.boundingBox() : null,
  });
  let places = await read();
  await expect
    .poll(async () => {
      const before = JSON.stringify(places);
      places = await read();
      return JSON.stringify(places) === before;
    }, `the card "${title}" holds still`)
    .toBe(true);
  const { card, text } = places;
  const position =
    card && text
      ? { x: text.x - card.x + Math.min(8, text.width / 2), y: text.y - card.y + text.height / 2 }
      : { x: 40, y: 24 };
  await open.click({ position });
}

/** The whole card (content, item boxes, chips and hover toolbar) with the given title. */
export function cardRootByTitle(page: Page, title: string) {
  return page.locator('[data-note-id]').filter({ has: cardByTitle(page, title) });
}

/** The document's scroll and client widths: scrollWidth > clientWidth means it scrolls sideways. */
export async function pageWidths(
  page: Page,
): Promise<{ scrollWidth: number; clientWidth: number; innerWidth: number }> {
  return (await page.evaluate(`({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  })`)) as { scrollWidth: number; clientWidth: number; innerWidth: number };
}

/**
 * Resizes the window and waits for the page to follow: the grid re-measures its
 * column on a resize observer, so the card has to settle at its new width too.
 */
export async function resizeTo(page: Page, width: number, height = 900) {
  await page.setViewportSize({ width, height });
  await expect.poll(async () => (await pageWidths(page)).clientWidth).toBe(width);
}

/** What sticks out past the window's right edge, widest first: names the culprit when a page scrolls sideways. */
export async function overflowCulprits(page: Page): Promise<string[]> {
  return (await page.evaluate(`(() => {
    const limit = document.documentElement.clientWidth;
    return [...document.querySelectorAll('body *')]
      .map((el) => ({ el, right: Math.round(el.getBoundingClientRect().right) }))
      .filter(({ el, right }) => right > limit && getComputedStyle(el).position !== 'fixed')
      .sort((a, b) => b.right - a.right)
      .slice(0, 5)
      .map(({ el, right }) => el.tagName.toLowerCase() + '.' + String(el.className).slice(0, 80) + ' right=' + right);
  })()`)) as string[];
}

/** The page fits the window: no sideways scroll once the grid has re-measured; names what sticks out if it never does. */
export async function expectNoSidewaysScroll(page: Page) {
  const overflow = async () => {
    const widths = await pageWidths(page);
    return widths.scrollWidth - widths.clientWidth;
  };
  try {
    await expect.poll(overflow).toBe(0);
  } catch (err) {
    const culprits = (await overflowCulprits(page)).join(' | ');
    throw new Error(`page scrolls sideways by ${await overflow()}px; sticking out: ${culprits}`, {
      cause: err,
    });
  }
}

/**
 * Opens a note someone just shared with this account. Keep asks first ("This
 * note has been shared with you"), and "Open note" accepts it for good; a note
 * already accepted opens straight away.
 */
export async function openSharedNote(page: Page, title: string) {
  await openNoteCard(page, title);
  const question = page.getByRole('alertdialog', { name: 'This note has been shared with you' });
  const editor = page.getByRole('dialog');
  await expect(question.or(editor).first()).toBeVisible();
  if (await question.isVisible()) {
    await question.getByRole('button', { name: 'Open note' }).click();
  }
  await expect(editor).toBeVisible();
}

/** Presses a tile of the search page once its card has risen into place: until then it slips from under the pointer. */
export async function pressSearchTile(page: Page, card: string, name: string) {
  const region = page.getByRole('region', { name: card });
  await region.evaluate(async (el) => {
    type Moving = { getAnimations(): { finished: Promise<unknown> }[] };
    await Promise.all((el as unknown as Moving).getAnimations().map((a) => a.finished));
  });
  await region.getByRole('button', { name }).click();
}

/** The editor morphs open from its card; pixel math has to wait for it to land. */
export async function settledEditor(page: Page) {
  const dialog = page.getByRole('dialog');
  // The first note opened on a page also waits for the editor's code.
  await dialog.waitFor();
  let previous = -1;
  await expect
    .poll(async () => {
      const width = (await dialog.boundingBox())?.width ?? -1;
      const settled = width > 0 && width === previous;
      previous = width;
      return settled;
    })
    .toBe(true);
  return dialog;
}
