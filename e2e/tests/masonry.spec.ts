import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, signUpFreshUser } from './helpers.js';

/**
 * The board's masonry, on whichever engine the browser gets: the JS engine
 * (absolute cards) in the `chromium` project, the browser's own
 * `display: grid-lanes` in `chromium-lanes` (Chromium with its experimental
 * flag) and, when run locally with OPENKEEP_E2E_WEBKIT=1, in `webkit`, which
 * ships it. Either way the cards must land where Keep's flow puts them: in
 * order, each in the shortest column, leftmost on ties.
 */

const native = () => test.info().project.name !== 'chromium';

/** Oldest first, so the board (newest first) reads A, B, C, D, E, F. */
const NOTES: [string, number][] = [
  ['F', 1],
  ['E', 2],
  ['D', 6],
  ['C', 1],
  ['B', 4],
  ['A', 2],
];

async function seed(context: BrowserContext, page: Page) {
  await signUpFreshUser(context);
  for (const [title, lines] of NOTES) {
    const bodyHtml = Array.from({ length: lines }, (_, i) => `<p>line ${i + 1}</p>`).join('');
    const res = await context.request.post('/api/notes', { data: { title, bodyHtml } });
    expect(res.ok()).toBe(true);
  }
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  await expect(cardByTitle(page, 'F')).toBeVisible();
}

const titles = (page: Page) =>
  page
    .locator('[data-note-id] [data-card-open]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') ?? ''));

/**
 * Where every card is, against where Keep's flow says it should be, computed
 * here from the cards' own heights: columns and tops, within a pixel.
 */
async function checkKeepFlow(page: Page) {
  const boxes = await page.locator('[data-note-id]').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, h: r.height, w: r.width };
    }),
  );
  const grid = page.locator('[data-masonry]').first();
  const origin = await grid.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y };
  });
  const gutter = 16;
  const step = (boxes[0]?.w ?? 240) + gutter;
  const width = (await grid.boundingBox())?.width ?? 0;
  const cols = Math.max(1, Math.round((width + gutter) / step));
  const heights = new Array<number>(cols).fill(0);
  for (const box of boxes) {
    let col = 0;
    for (let c = 1; c < heights.length; c++) if (heights[c]! < heights[col]! - 0.5) col = c;
    expect(Math.abs(box.x - origin.x - col * step)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y - origin.y - heights[col]!)).toBeLessThanOrEqual(1.5);
    heights[col]! += box.h + gutter;
  }
}

/** The JS engine slides cards into place (180ms): judge the layout once it lands. */
const expectKeepFlow = (page: Page) =>
  expect
    .poll(() =>
      checkKeepFlow(page).then(
        () => true,
        (err: Error) => err.message,
      ),
    )
    .toBe(true);

test('the board follows Keep’s flow, and keeps it through edits, keys and drags', async ({
  context,
  page,
}) => {
  await seed(context, page);
  const grid = page.locator('[data-masonry]').first();

  // The engine the browser should get, and what that means for the cards.
  await expect(grid).toHaveAttribute('data-masonry', native() ? 'native' : 'js');
  if (native()) {
    expect(await page.evaluate("CSS.supports('display', 'grid-lanes')")).toBe(true);
    await expect(grid).toHaveCSS('display', 'grid-lanes');
    await expect(page.locator('[data-note-id]').first()).toHaveCSS('position', 'static');
  } else {
    expect(await page.evaluate("CSS.supports('display', 'grid-lanes')")).toBe(false);
    await expect(page.locator('[data-note-id]').first()).toHaveCSS('position', 'absolute');
  }
  expect(await titles(page)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  await expectKeepFlow(page);

  // Keyboard order is the notes' order, whatever the columns: j walks it.
  await page.getByRole('button', { name: 'Refresh' }).focus();
  for (const title of ['A', 'B', 'C', 'D']) {
    await page.keyboard.press('j');
    await expect(cardRootByTitle(page, title).locator('> div').first()).toHaveClass(/ring-2/);
  }

  // A card that grows pushes the cards under it, and the flow is redone.
  const before = await cardRootByTitle(page, 'A').boundingBox();
  await cardByTitle(page, 'A').click();
  const body = page.getByRole('dialog').locator('.tiptap');
  await body.click();
  await page.keyboard.press('End');
  for (let i = 0; i < 6; i++) await page.keyboard.press('Enter');
  await page.keyboard.type('grown');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect
    .poll(async () => (await cardRootByTitle(page, 'A').boundingBox())?.height ?? 0)
    .toBeGreaterThan((before?.height ?? 0) + 100);
  await expectKeepFlow(page);
  await expect(grid).toHaveAttribute('data-masonry', native() ? 'native' : 'js');

  // A drag hands the board to the JS engine for its preview and back on drop;
  // the new order is saved.
  await cardRootByTitle(page, 'F').dragTo(cardRootByTitle(page, 'A'), {
    targetPosition: { x: 120, y: 10 },
  });
  await expect.poll(() => titles(page)).toEqual(['F', 'A', 'B', 'C', 'D', 'E']);
  await expect(grid).toHaveAttribute('data-masonry', native() ? 'native' : 'js');
  await expectKeepFlow(page);
  await page.reload();
  await expect(cardByTitle(page, 'F')).toBeVisible();
  expect(await titles(page)).toEqual(['F', 'A', 'B', 'C', 'D', 'E']);
  await expectKeepFlow(page);
});
