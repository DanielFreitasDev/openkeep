import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, signUpFreshUser } from './helpers.js';

/**
 * A touch screen wider than 768px (a tablet, a touch-first hybrid) has no
 * hover, so the card's pin, select mark and toolbar cannot wait for one: they
 * show. A mouse keeps Keep's hover reveal. Chromium's touch emulation reports
 * `(hover: none)`, which is what the reveal is gated on.
 */

const bar = (page: Page) => page.getByTestId('selection-bar');

async function seed(context: BrowserContext, page: Page, title: string) {
  await signUpFreshUser(context);
  const res = await context.request.post('/api/notes', {
    data: { type: 'text', title, bodyHtml: '<p>touch body</p>' },
  });
  expect(res.ok()).toBe(true);
  await page.goto('/');
  await expect(cardByTitle(page, title)).toBeVisible();
}

/** The computed opacity of the element itself or the nearest ancestor that fades it. */
const opacityOf = (page: Page, title: string, name: string) =>
  cardRootByTitle(page, title)
    .getByRole('button', { name, exact: true })
    .evaluate((el) => {
      // No DOM lib in this package: the page's own objects, loosely typed.
      type Box = { parentElement: Box | null; hasAttribute(name: string): boolean };
      const win = globalThis as unknown as { getComputedStyle(n: Box): { opacity: string } };
      let shown = 1;
      for (
        let n = el as unknown as Box | null;
        n && !n.hasAttribute('data-note-id');
        n = n.parentElement
      ) {
        shown *= Number(win.getComputedStyle(n).opacity);
      }
      return Math.round(shown * 100) / 100;
    });

for (const width of [1024, 1366]) {
  test.describe(`touch screen at ${width}px`, () => {
    test.use({ hasTouch: true, isMobile: false, viewport: { width, height: 800 } });

    test('the card actions show without a hover, and a tap uses them', async ({
      context,
      page,
    }) => {
      await seed(context, page, 'Tablet note');
      expect(await page.evaluate("matchMedia('(hover: hover)').matches")).toBe(false);

      // No hover has happened: the select mark, the pin (its glyph at 38%, as
      // on a hover) and the toolbar show.
      expect(await opacityOf(page, 'Tablet note', 'Select note')).toBe(1);
      expect(await opacityOf(page, 'Tablet note', 'Pin note')).toBe(0.38);
      // Keep's toolbar glyphs sit at 71%.
      expect(await opacityOf(page, 'Tablet note', 'Archive')).toBe(0.71);
      expect(await opacityOf(page, 'Tablet note', 'More')).toBe(0.71);

      // A tap on the select mark selects; one on the card then toggles it off.
      await cardRootByTitle(page, 'Tablet note').getByRole('button', { name: 'Select note' }).tap();
      await expect(bar(page)).toBeVisible();
      await expect(page.getByText('1 selected')).toBeVisible();
      await cardByTitle(page, 'Tablet note').tap();
      await expect(bar(page)).toBeHidden();
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // A tap on Archive archives, no hover needed.
      await cardRootByTitle(page, 'Tablet note').getByRole('button', { name: 'Archive' }).tap();
      await expect(page.getByText('Note archived')).toBeVisible();
      await expect(cardByTitle(page, 'Tablet note')).toHaveCount(0);
    });

    test('a long press selects the card', async ({ context, page }) => {
      await seed(context, page, 'Press me');
      const card = cardByTitle(page, 'Press me');
      const box = await card.boundingBox();
      if (!box) throw new Error('card has no box');
      const at = { clientX: box.x + 40, clientY: box.y + 20 };
      await card.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, ...at });
      await page.waitForTimeout(700);
      await card.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true, ...at });
      await expect(bar(page)).toBeVisible();
      await expect(page.getByText('1 selected')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  });
}

test.describe('mouse at 1366px', () => {
  test.use({ viewport: { width: 1366, height: 800 } });

  test('the card actions still wait for the hover (Keep)', async ({ context, page }) => {
    await seed(context, page, 'Mouse note');
    expect(await page.evaluate("matchMedia('(hover: hover)').matches")).toBe(true);
    await page.mouse.move(5, 5);
    await expect.poll(() => opacityOf(page, 'Mouse note', 'Archive')).toBe(0);
    expect(await opacityOf(page, 'Mouse note', 'Select note')).toBe(0);
    expect(await opacityOf(page, 'Mouse note', 'Pin note')).toBe(0);

    await cardRootByTitle(page, 'Mouse note').hover();
    await expect.poll(() => opacityOf(page, 'Mouse note', 'Archive')).toBe(0.71);
    await expect.poll(() => opacityOf(page, 'Mouse note', 'Select note')).toBe(1);
    await expect.poll(() => opacityOf(page, 'Mouse note', 'Pin note')).toBe(0.38);

    // Keep's hover shadow is a layer of its own that fades in; the card's own
    // box keeps no shadow, so its edge and paper never change.
    const card = cardRootByTitle(page, 'Mouse note').locator('> div').first();
    const shadowLayer = card.locator('> div[aria-hidden="true"]').first();
    await expect(card).toHaveCSS('box-shadow', 'none');
    await expect(shadowLayer).toHaveCSS('opacity', '1');
    await expect(shadowLayer).toHaveCSS(
      'box-shadow',
      'rgba(60, 64, 67, 0.3) 0px 1px 2px 0px, rgba(60, 64, 67, 0.15) 0px 1px 3px 1px',
    );
    const [cardBox, layerBox] = [await card.boundingBox(), await shadowLayer.boundingBox()];
    expect(layerBox).toEqual(cardBox);
    await page.mouse.move(5, 5);
    await expect(shadowLayer).toHaveCSS('opacity', '0');
  });
});

test.describe('label chips in the open note', () => {
  async function labelledNote(context: BrowserContext, page: Page) {
    await signUpFreshUser(context);
    const note = await (
      await context.request.post('/api/notes', {
        data: { title: 'Chip note', bodyHtml: '<p>x</p>' },
      })
    ).json();
    const label = await (
      await context.request.post('/api/labels', { data: { name: 'Travel' } })
    ).json();
    expect((await context.request.put(`/api/notes/${note.id}/labels/${label.id}`)).ok()).toBe(true);
    await page.goto('/');
    await cardByTitle(page, 'Chip note').click();
    return page.getByRole('dialog');
  }

  test('the keyboard reaches a chip’s remove button without a hover', async ({ context, page }) => {
    const dialog = await labelledNote(context, page);
    const remove = dialog.getByRole('button', { name: 'Remove label Travel' });
    await expect(remove).toBeHidden();
    await dialog.getByRole('button', { name: 'Travel', exact: true }).focus();
    await expect(remove).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(remove).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('button', { name: 'Travel', exact: true })).toHaveCount(0);
  });

  test.describe('on a touch screen', () => {
    test.use({ hasTouch: true, isMobile: false, viewport: { width: 1024, height: 800 } });

    test('the remove button shows by itself, and a tap removes the label', async ({
      context,
      page,
    }) => {
      const dialog = await labelledNote(context, page);
      const remove = dialog.getByRole('button', { name: 'Remove label Travel' });
      await expect(remove).toBeVisible();
      await remove.tap();
      await expect(dialog.getByRole('button', { name: 'Travel', exact: true })).toHaveCount(0);
    });
  });
});
