import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';

/**
 * Geometry and styles measured on keep.google.com (Chrome 159, 1440×900, DPR 1,
 * 2026-12-19 visual audit) that a regression would silently move. Each test
 * names the audit finding it pins.
 */
test.use({ viewport: { width: 1440, height: 900 } });

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('no box');
  return b;
}

async function newList(page: Page, title: string, items: string[]) {
  await page.getByRole('button', { name: 'New list' }).click();
  if (title) await page.getByLabel('Title', { exact: true }).fill(title);
  for (const [i, item] of items.entries()) {
    await page.getByRole('textbox', { name: 'List item' }).last().fill(item);
    if (i < items.length - 1) await page.keyboard.press('Enter');
  }
  await page.locator('main').getByRole('button', { name: 'Close' }).click();
}

async function darkTheme(page: Page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
}

test.describe('board and header', () => {
  test.beforeEach(async ({ context, page }) => {
    await signUpFreshUser(context);
    await page.goto('/');
    await expect(page.getByLabel('Take a note…')).toBeVisible();
  });

  test('#1 Archive, Reminders, Trash and a label put their name where the logo was', async ({
    page,
  }) => {
    const header = page.locator('header').first();
    await expect(header.getByRole('link', { name: 'OpenKeep' })).toBeVisible();
    await expect(header.locator('[data-view-title]')).toHaveCount(0);

    for (const [hash, name] of [
      ['#archive', 'Archive'],
      ['#reminders', 'Reminders'],
      ['#trash', 'Trash'],
    ] as const) {
      await page.goto(`/${hash}`);
      const title = header.locator('[data-view-title]');
      await expect(title).toHaveText(name);
      await expect(header.getByRole('link', { name: 'OpenKeep' })).toHaveCount(0);
      // Google Sans 20px, its text 4px after the logo's place (x=68 at 1440),
      // a pixel below the bar's centre line (Keep's run at y=20, 25px tall).
      await expect(title).toHaveCSS('font-size', '20px');
      await expect(title).toHaveCSS('letter-spacing', '0.25px');
      await expect(title).toHaveCSS('padding-left', '4px');
      const b = await box(title);
      expect(b.x).toBe(64);
      expect(b.y + b.height / 2).toBe(33);
      // The page still has its one h1, for screen readers.
      await expect(page.getByRole('heading', { level: 1, name })).toHaveCount(1);
    }
  });

  test('the Trash banner: Roboto 17px italic, its words 24px under the header', async ({
    page,
  }) => {
    await page.goto('/#trash');
    const banner = page.getByText('Notes in Trash are deleted after 7 days.');
    await expect(banner).toBeVisible();
    await expect(banner).toHaveCSS('font-size', '17px');
    await expect(banner).toHaveCSS('font-style', 'italic');
    await expect
      .poll(() => page.evaluate("document.fonts.check('italic 400 17px Roboto')"))
      .toBe(true);
    expect((await box(banner)).y).toBe(88);
    // With nothing to empty there is no button, and the banner is 52px high.
    expect((await box(banner.locator('xpath=..'))).height).toBe(52);
  });

  test('#11/#12 the search field gives 49px back once something is typed, unchecked spelling', async ({
    page,
  }) => {
    const field = page.locator('header').first().getByRole('textbox', { name: 'Search' });
    await field.click();
    await expect(field).toHaveAttribute('spellcheck', 'false');
    const empty = (await box(field)).width;
    expect(empty).toBe(664);
    await field.pressSequentially('OKP');
    await expect.poll(async () => (await box(field)).width).toBe(615);
  });

  test('#4 dark theme: the focused search field is light grey with dark text', async ({ page }) => {
    await darkTheme(page);
    const field = page.locator('header').first().getByRole('textbox', { name: 'Search' });
    await field.click();
    await expect(field.locator('xpath=..')).toHaveCSS('background-color', 'rgb(240, 244, 249)');
    await field.pressSequentially('x');
    await expect(field).toHaveCSS('color', 'rgb(48, 48, 48)');
  });

  test('#9 an untitled list sits 12px under the card edge; one item makes a 104px card', async ({
    page,
  }) => {
    await newList(page, '', ['OKP single item']);
    await newList(page, '', ['OKP one', 'two']);
    const single = page.locator('[data-note-id]').filter({ hasText: 'OKP single item' });
    const pair = page.locator('[data-note-id]').filter({ hasText: 'OKP one' });
    const singleCard = await box(single);
    const pairCard = await box(pair);
    // The item's 24px line starts 16.5px down, so its 18px run sits at 19.5 (Keep).
    const item = await box(single.getByText('OKP single item'));
    expect(item.y - singleCard.y).toBe(16.5);
    expect(singleCard.height).toBe(104);
    expect(pairCard.height).toBe(130);
  });

  test('#13 menus fade in over 218ms and the button that opened them stays at rest', async ({
    page,
  }) => {
    const gear = page.getByRole('button', { name: 'Settings' });
    await gear.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu).toHaveCSS('animation-name', 'fade-in');
    await expect(menu).toHaveCSS('animation-duration', '0.218s');
    await expect(menu).toHaveCSS('animation-timing-function', 'ease');
    await page.mouse.move(1439, 450);
    await expect(gear).toHaveCSS('opacity', '0.54');
    await expect(gear).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  });

  test('#18 the Google bar tips wait about 545ms and hang 4px under, 8px off the edge', async ({
    page,
  }) => {
    // Stopped, so that only the time asked for goes by, however slow the machine.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.mouse.move(700, 600);
    const menuButton = page.getByRole('button', { name: 'Main menu' });
    await menuButton.hover();
    const tip = page.getByTestId('tooltip');
    await page.clock.runFor(500);
    await expect(tip).toHaveCount(0);
    await page.clock.runFor(30);
    await expect(tip).toHaveText('Main menu');
    const control = await box(menuButton);
    const bubble = await box(tip);
    expect(bubble.y).toBeCloseTo(control.y + control.height + 4, 1);
    expect(bubble.x).toBe(8);
    await expect(tip).toHaveCSS('letter-spacing', '0.8px');
    await expect(tip).toHaveCSS('font-weight', '500');
  });

  test("#19 a toolbar tip is centred with its whole-pixel width, as Keep's lands", async ({
    page,
  }) => {
    await composeNote(page, { title: 'Tipped', body: 'body' });
    const root = cardRootByTitle(page, 'Tipped');
    await root.hover();
    const archive = root.getByRole('button', { name: 'Archive' });
    await archive.hover();
    const tip = page.getByTestId('tooltip');
    await expect(tip).toHaveText('Archive');
    const control = await box(archive);
    const width = await tip.evaluate(
      (el) => (el as unknown as { offsetWidth: number }).offsetWidth,
    );
    const bubble = await box(tip);
    expect(bubble.x).toBeCloseTo(control.x + control.width / 2 - width / 2, 2);
    expect(bubble.y).toBeCloseTo(control.y + control.height, 2);
  });

  test("#2 Add label opens under the card's More button and keeps the card hovered", async ({
    page,
  }) => {
    await composeNote(page, { title: 'Picked', body: 'body' });
    const root = cardRootByTitle(page, 'Picked');
    await root.hover();
    const more = root.getByRole('button', { name: 'More', exact: true });
    const moreBox = await box(more);
    await more.click();
    await page.getByRole('menuitem', { name: 'Add label' }).click();
    const field = page.getByRole('textbox', { name: 'Enter label name' });
    await expect(field).toBeFocused();
    const picker = page.getByRole('dialog').filter({ has: field });
    const pickerBox = await box(picker);
    expect(pickerBox.x).toBeCloseTo(moreBox.x, 0);
    expect(pickerBox.y).toBeCloseTo(moreBox.y + moreBox.height, 0);
    expect(pickerBox.width).toBe(225);
    // Keep's field: 20px tall, 12px in, 35px down.
    const fieldBox = await box(field);
    expect(fieldBox.height).toBe(20);
    expect(fieldBox.x - pickerBox.x).toBeCloseTo(12, 0);
    expect(fieldBox.y - pickerBox.y).toBeCloseTo(35, 0);
    // The pointer is on the picker, not the card, and the card stays hovered.
    await page.mouse.move(pickerBox.x + 20, pickerBox.y + 20);
    await expect(root.getByRole('button', { name: 'Select note' })).toHaveCSS('opacity', '1');
    await expect(more).toHaveCSS('opacity', '0.71');
  });

  test('#6 the drawer keeps the page lit while a note is open', async ({ page }) => {
    await composeNote(page, { title: 'Lit', body: 'body' });
    // By CSS: the open editor hides the page around it from the accessibility tree.
    const notes = page.locator('nav[aria-label="Main menu"] a').filter({ hasText: 'Notes' });
    await expect(notes).toHaveAttribute('aria-current', 'page');
    await openNoteCard(page, 'Lit');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(notes).toHaveAttribute('aria-current', 'page');
    await expect(notes).toHaveCSS('background-color', 'rgb(254, 239, 195)');
  });

  test('#14 the editor grows a blank sheet and fades the note in (218ms, ease-in)', async ({
    page,
  }) => {
    await composeNote(page, { title: 'Morph', body: 'body' });
    await cardByTitle(page, 'Morph').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    // Read the animations the open started on the sheet's children.
    const fades = (await page.evaluate(`(() => {
      const sheet = document.querySelector('[role="dialog"]');
      return Array.from(sheet.children).flatMap((c) => c.getAnimations()).map((a) => ({
        duration: a.effect.getTiming().duration,
        easing: a.effect.getTiming().easing,
        from: String(a.effect.getKeyframes()[0].opacity),
      }));
    })()`)) as { duration: number; easing: string; from: string }[];
    expect(fades.length).toBeGreaterThan(0);
    for (const fade of fades) expect(fade).toEqual({ duration: 218, easing: 'ease-in', from: '0' });
  });

  test('#3 the open note hangs its palette 15px right of the button, 4px over its foot', async ({
    page,
  }) => {
    await composeNote(page, { title: 'Painted', body: 'body' });
    await openNoteCard(page, 'Painted');
    const dialog = page.getByRole('dialog', { name: 'Painted' });
    const button = dialog.getByRole('button', { name: 'Background options' });
    // Measured once the open morph has run.
    await expect.poll(() => page.evaluate('document.getAnimations().length')).toBe(0);
    const b = await box(button);
    await button.click();
    const palette = page.getByRole('dialog', { name: /^Background options\./ });
    await expect(palette).toBeVisible();
    const p = await box(palette);
    expect(p.x).toBeCloseTo(b.x + 15, 0);
    expect(p.y).toBeCloseTo(b.y + b.height - 4, 0);
  });

  test('#4 dark theme: a hovered drawer row is #28292c', async ({ page }) => {
    await darkTheme(page);
    const archive = page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', {
      name: 'Archive',
    });
    await archive.hover();
    await expect(archive).toHaveCSS('background-color', 'rgba(232, 234, 237, 0.04)');
  });
});

test.describe('one-time tips', () => {
  test.beforeEach(async ({ context, page }) => {
    await signUpFreshUser(context, 'Tips User', { tips: true });
    await page.goto('/');
    await expect(page.getByLabel('Take a note…')).toBeVisible();
  });

  test("Keep's dark-theme card: 496×142 at (356,174)", async ({ page }) => {
    await composeNote(page, { title: 'First', body: 'note' });
    const promo = page.getByRole('region', { name: 'Dark theme is here' });
    await expect(promo).toBeVisible();
    const b = await box(promo);
    expect([b.x, b.y, b.width, b.height]).toEqual([356, 174, 496, 142]);
  });

  test('#4 the list tip band turns #8ab4f8 with #202124 words in the dark theme', async ({
    page,
  }) => {
    await darkTheme(page);
    await newList(page, 'Tipped list', ['alpha', 'beta']);
    await openNoteCard(page, 'Tipped list');
    const gotIt = page.getByRole('dialog').getByRole('button', { name: 'Got it' });
    await expect(gotIt).toBeVisible();
    await expect(gotIt).toHaveCSS('color', 'rgb(32, 33, 36)');
    await expect(gotIt.locator('xpath=..')).toHaveCSS('background-color', 'rgb(138, 180, 248)');
  });
});

test.describe('dialogs', () => {
  test.beforeEach(async ({ context, page }) => {
    await signUpFreshUser(context, 'Pat Example');
    await page.goto('/');
    await expect(page.getByLabel('Take a note…')).toBeVisible();
  });

  test('#8 the collaborators dialog sets "(Owner)" in Roboto italic', async ({ page }) => {
    await composeNote(page, { title: 'Shared', body: 'body' });
    await openNoteCard(page, 'Shared');
    await page.getByRole('dialog').getByRole('button', { name: 'Collaborator' }).click();
    const owner = page.getByText('(Owner)', { exact: true });
    await expect(owner).toBeVisible();
    await expect(owner).toHaveCSS('font-style', 'italic');
    // The text shows before its font has come.
    await expect
      .poll(() => page.evaluate("document.fonts.check('italic 400 13px Roboto')"))
      .toBe(true);
  });
});

/**
 * Keep's version history for a note with one version (keep-details, 2026-12-19,
 * Chrome 159): EN 381.23×438 at (529.5,233), "Download" 116×36 at x=755,
 * "Dismiss" at 823; pt-BR 428.64 wide at 505.5, "Download" left in English,
 * "Dispensar" 91px. OpenKeep lands on those exact boxes in Chrome 159 (audit
 * probe). Playwright's Chromium shapes the subtitle a little differently
 * (319.81px instead of 317.23 in English), so this pins Keep's rules rather than
 * Chrome 159's numbers: as wide as the subtitle plus 64px, centred on a half
 * pixel, 233px down and 438px tall, Download 24px and the list's scrollbar (which
 * a headless browser hides) from the right edge, the dismiss button 12px.
 */
for (const { locale, more, history, dismiss } of [
  { locale: 'en-US', more: 'More', history: 'Version history', dismiss: 'Dismiss' },
  { locale: 'pt-BR', more: 'Mais', history: 'Histórico de versões', dismiss: 'Dispensar' },
]) {
  test.describe(`version history (${locale})`, () => {
    test.use({ locale });

    test('sits where Keep puts it', async ({ context, page }) => {
      await signUpFreshUser(context);
      await page.goto('/');
      await expect(page.locator('main')).toBeVisible();
      const created = await page.request.post('/api/notes', {
        data: { type: 'text', title: 'History', bodyHtml: '<p>one</p>' },
      });
      expect(created.ok()).toBeTruthy();
      await page.reload();
      const root = cardRootByTitle(page, 'History');
      await root.hover();
      await root.getByRole('button', { name: more, exact: true }).click();
      await page.getByRole('menuitem', { name: history }).click();
      const dialog = page.getByRole('dialog').filter({ hasText: history });
      await expect(dialog).toBeVisible();
      const d = await box(dialog);
      const subtitle = await box(dialog.locator('p'));
      expect(d.width).toBeCloseTo(subtitle.width + 64, 2);
      expect(d.x).toBe(Math.round(((1440 - d.width) / 2) * 2) / 2);
      expect(d.y).toBe(233);
      expect(d.height).toBe(438);
      // "Download" stays in English in both languages, as Keep's does.
      const dl = await box(dialog.getByRole('button', { name: 'Download', exact: true }));
      expect(dl.height).toBe(36);
      const scrollbar = await dialog
        .getByRole('list')
        .first()
        .evaluate((el) => {
          const list = el as unknown as { offsetWidth: number; clientWidth: number };
          return list.offsetWidth - list.clientWidth;
        });
      expect(d.x + d.width - (dl.x + dl.width)).toBeCloseTo(24 + scrollbar, 0);
      const dismissBox = await box(dialog.getByRole('button', { name: dismiss, exact: true }));
      expect(d.x + d.width - (dismissBox.x + dismissBox.width)).toBeCloseTo(12, 0);
      expect(dismissBox.y).toBe(627);
    });
  });
}

test.describe('narrow header (390px)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("#1 below 600px the page's name sits 4px after the menu, centred in the 56px bar", async ({
    context,
    page,
  }) => {
    await signUpFreshUser(context);
    await page.goto('/#archive');
    const title = page.locator('header').first().locator('[data-view-title]');
    await expect(title).toHaveText('Archive');
    const b = await box(title);
    // Keep: the text at x=64 (the span's 4px padding starts at 60), y=15, 25px tall.
    expect(b.x).toBe(60);
    expect(b.y + b.height / 2).toBe(28);
  });
});
