import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, signUpFreshUser } from './helpers.js';

/**
 * Keep web hides a card's pin, select mark and toolbar until the card is
 * hovered or holds the focus, on a touch screen too (keep.google.com under
 * touch emulation at 1280 and 1440px, 2026-12-19): a tap opens the note, a
 * long press opens it as well, and the card shows its actions once the note
 * is closed and the focus is back on it. Selecting by a long press is the
 * phone layout's gesture (an OpenKeep extra, `mobile.spec.ts`).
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

/** A real touch, held for `ms`: the browser's own tap or long-press handling decides what follows. */
async function touchHold(page: Page, x: number, y: number, ms: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

for (const width of [1024, 1366]) {
  test.describe(`touch screen at ${width}px`, () => {
    test.use({ hasTouch: true, isMobile: false, viewport: { width, height: 800 } });

    test('the card actions wait for the focus, and a tap opens the note (Keep)', async ({
      context,
      page,
    }) => {
      await seed(context, page, 'Tablet note');
      expect(await page.evaluate("matchMedia('(hover: hover)').matches")).toBe(false);

      // No hover and no focus: Keep shows none of the card's actions.
      expect(await opacityOf(page, 'Tablet note', 'Select note')).toBe(0);
      expect(await opacityOf(page, 'Tablet note', 'Pin')).toBe(0);
      expect(await opacityOf(page, 'Tablet note', 'Archive')).toBe(0);

      await cardByTitle(page, 'Tablet note').tap();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // Back on the card, the focus shows them: the mark, the pin's glyph at
      // 38% (as on a hover) and Keep's toolbar glyphs at 71%.
      await expect(cardByTitle(page, 'Tablet note')).toBeFocused();
      await expect.poll(() => opacityOf(page, 'Tablet note', 'Select note')).toBe(1);
      await expect.poll(() => opacityOf(page, 'Tablet note', 'Pin')).toBe(0.38);
      await expect.poll(() => opacityOf(page, 'Tablet note', 'Archive')).toBe(0.71);

      // Shown, they work by touch: the mark selects, a tap on the card
      // toggles it off, Archive archives.
      await cardRootByTitle(page, 'Tablet note').getByRole('button', { name: 'Select note' }).tap();
      await expect(bar(page)).toBeVisible();
      await expect(page.getByText('1 selected')).toBeVisible();
      await cardByTitle(page, 'Tablet note').tap();
      await expect(bar(page)).toBeHidden();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect.poll(() => opacityOf(page, 'Tablet note', 'Archive')).toBe(0.71);
      await cardRootByTitle(page, 'Tablet note').getByRole('button', { name: 'Archive' }).tap();
      await expect(page.getByText('Note archived')).toBeVisible();
      await expect(cardByTitle(page, 'Tablet note')).toHaveCount(0);
    });

    test('a long press opens the note, as a tap does (Keep)', async ({ context, page }) => {
      await seed(context, page, 'Press me');
      const box = await cardByTitle(page, 'Press me').boundingBox();
      if (!box) throw new Error('card has no box');
      await touchHold(page, box.x + 40, box.y + 20, 1000);
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(bar(page)).toBeHidden();
    });
  });
}

test.describe('mouse at 1366px', () => {
  test.use({ viewport: { width: 1366, height: 800 } });

  test('the card actions wait for the hover, and the shadow is not animated (Keep)', async ({
    context,
    page,
  }) => {
    await seed(context, page, 'Mouse note');
    expect(await page.evaluate("matchMedia('(hover: hover)').matches")).toBe(true);
    await page.mouse.move(5, 5);
    await expect.poll(() => opacityOf(page, 'Mouse note', 'Archive')).toBe(0);
    expect(await opacityOf(page, 'Mouse note', 'Select note')).toBe(0);
    expect(await opacityOf(page, 'Mouse note', 'Pin')).toBe(0);

    // Keep's hover shadow is cast by a transparent box under the card (the
    // grid's wrapper here), so the card's own edge and paper never change;
    // and it is not animated: full on the first frame of the hover, gone on
    // the first frame after (read at once, a fade would still be under way).
    const wrapper = cardRootByTitle(page, 'Mouse note');
    const card = wrapper.locator('> div').first();
    const shadowNow = () =>
      wrapper.evaluate((el) => {
        const win = globalThis as unknown as {
          getComputedStyle(n: unknown): { boxShadow: string };
        };
        return win.getComputedStyle(el).boxShadow;
      });
    await wrapper.hover();
    expect(await shadowNow()).toBe(
      'rgba(60, 64, 67, 0.3) 0px 1px 2px 0px, rgba(60, 64, 67, 0.15) 0px 1px 3px 1px',
    );
    await expect(card).toHaveCSS('box-shadow', 'none');
    expect(await wrapper.boundingBox()).toEqual(await card.boundingBox());
    await expect(wrapper).toHaveCSS('border-radius', '8px');

    // The actions fade in.
    await expect.poll(() => opacityOf(page, 'Mouse note', 'Archive')).toBe(0.71);
    await expect.poll(() => opacityOf(page, 'Mouse note', 'Select note')).toBe(1);
    await expect.poll(() => opacityOf(page, 'Mouse note', 'Pin')).toBe(0.38);

    await page.mouse.move(5, 5);
    expect(await shadowNow()).toBe('none');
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
    const remove = dialog.getByRole('button', { name: 'Remove label', exact: true });
    await expect(remove).toHaveCSS('opacity', '0');
    await dialog.getByRole('button', { name: 'Travel', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(remove).toBeFocused();
    await expect(remove).toHaveCSS('opacity', '0.54');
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
      const remove = dialog.getByRole('button', { name: 'Remove label', exact: true });
      await expect(remove).toHaveCSS('opacity', '0.54');
      await remove.tap();
      await expect(dialog.getByRole('button', { name: 'Travel', exact: true })).toHaveCount(0);
    });
  });
});
