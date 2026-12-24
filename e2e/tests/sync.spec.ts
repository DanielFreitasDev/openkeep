import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  openNoteCard,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';

/** Keeps the next list of notes back after the server has read it, until `release`. */
async function holdList(page: Page) {
  let holding = false;
  let release = () => {};
  let read = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  const wasRead = new Promise<void>((resolve) => (read = resolve));
  await page.route('**/api/notes', async (route) => {
    if (route.request().method() !== 'GET' || !holding) return route.fallback();
    holding = false;
    const response = await route.fetch();
    read();
    await released;
    await route.fulfill({ response });
  });
  return {
    hold: () => {
      holding = true;
    },
    asked: () => wasRead,
    release: () => release(),
  };
}

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test("Refresh runs Keep's sequence: a spinner, a cloud with a tick, the arrow again", async ({
  page,
}) => {
  const { hold, release } = await holdList(page);
  // Noted down as they come: the cloud stays for a second and a half, which a
  // busy machine may spend looking elsewhere.
  await page.evaluate(`{
    const seen = (window.syncSeen = []);
    const look = () => {
      const cloud = document.querySelector('[data-sync-cloud]').classList.contains('opacity-54');
      const state = cloud ? 'cloud' : document.querySelector('.keep-spinner') ? 'spinner' : 'arrow';
      if (seen.at(-1) !== state) seen.push(state);
    };
    look();
    new MutationObserver(look).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
    });
  }`);
  const refresh = page.getByRole('button', { name: 'Refresh' });
  hold();
  await refresh.click();
  await page.mouse.move(0, 400);

  // The arrow fades out as Keep's ring spinner turns in its place…
  await expect(page.locator('.keep-spinner')).toBeVisible();
  await expect(page.locator('button[aria-label="Refresh"]')).toHaveCSS('opacity', '0');
  release();
  // …then the sync lands: a cloud with a tick; and the arrow comes back, at the
  // header's 54%, ready for the next sync.
  await expect
    .poll(() => page.evaluate('window.syncSeen'))
    .toEqual(['arrow', 'spinner', 'cloud', 'arrow']);
  await expect(refresh).toHaveCSS('opacity', '0.54');
  await expect(page.locator('[data-sync-cloud]')).toHaveCSS('opacity', '0');
});

test('a list of notes that comes late takes nothing back', async ({ page }) => {
  await composeNote(page, { title: 'Typed in', body: 'text' });
  await composeNote(page, { title: 'Put away', body: 'text' });
  const { hold, asked, release } = await holdList(page);
  hold();
  await page.getByRole('button', { name: 'Refresh' }).click();
  // The server has read its notes: what follows is not in them.
  await asked();

  await cardRootByTitle(page, 'Put away').hover();
  await cardRootByTitle(page, 'Put away').getByRole('button', { name: 'Archive' }).click();
  await composeNote(page, { title: 'Made meanwhile', body: 'text' });
  await openNoteCard(page, 'Typed in');
  await settledEditor(page);
  const title = page.getByRole('dialog').getByRole('textbox', { name: 'Title' });
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH');
  await title.fill('Typed in meanwhile');
  await saved;

  release();
  // The sync is over once the arrow is back.
  await expect(page.locator('[data-sync-cloud]')).toHaveClass(/opacity-54/);
  await expect(title).toHaveValue('Typed in meanwhile');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(cardByTitle(page, 'Typed in meanwhile')).toBeVisible();
  await expect(cardByTitle(page, 'Made meanwhile')).toBeVisible();
  await expect(cardByTitle(page, 'Put away')).toHaveCount(0);
});

test('the cloud holds 1.53s before the arrow comes back (Keep: 1.50–1.52s)', async ({ page }) => {
  // Keep's indicator, measured over 5 runs (2026-12-19, refresh-timeline-pt.json):
  // the cloud fade starts once the sync lands, and the arrow's fade back
  // starts 1500–1517ms after it. The app's timers run on a fake clock here.
  await page.clock.install();
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await refresh.click();
  await page.mouse.move(0, 400);
  const cloud = page.locator('[data-sync-cloud]');
  await expect(page.locator('.keep-spinner')).toBeVisible();
  // Step the fake clock 10ms at a time until the sync lands and the cloud
  // shows (the spinner is held to 900ms, Keep's own sync time).
  // (Read off the class, not the computed opacity: the fade itself runs on
  // the real clock.)
  const cloudShown = `document.querySelector('[data-sync-cloud]').classList.contains('opacity-54')`;
  await expect
    .poll(async () => {
      await page.clock.runFor(10);
      return page.evaluate(cloudShown);
    })
    .toBe(true);
  // From that step, the arrow comes back 1530ms later: not at 1510…
  await page.clock.runFor(1510);
  await expect(refresh).toHaveCSS('opacity', '0');
  // …but by 1540.
  await page.clock.runFor(30);
  await expect(refresh).toHaveCSS('opacity', '0.54');
  await expect(cloud).toHaveCSS('opacity', '0');
});
