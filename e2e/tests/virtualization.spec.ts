import { expect, test } from '@playwright/test';
import { signUpFreshUser } from './helpers.js';

/**
 * Grid windowing (ROADMAP RD09): from 60 notes in a section only the cards
 * near the viewport mount; every note keeps its place in the layout, so the
 * page is as tall as the whole board and scrolling mounts what comes into view.
 */
const COUNT = 90;

test('a large board mounts only the cards near the viewport, and scrolling brings the rest', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  // Created oldest first, so "Note 001" ends up at the bottom of the board.
  for (let i = 1; i <= COUNT; i++) {
    const title = `Note ${String(i).padStart(3, '0')}`;
    const res = await context.request.post('/api/notes', {
      data: { title, bodyHtml: `<p>${title} body</p>` },
    });
    expect(res.ok()).toBeTruthy();
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const newest = `Note ${String(COUNT).padStart(3, '0')}`;
  await expect(page.getByRole('button', { name: newest, exact: true })).toBeVisible();

  const cards = page.locator('[data-note-id]');
  const mountedAtTop = await cards.count();
  expect(mountedAtTop).toBeGreaterThan(0);
  expect(mountedAtTop).toBeLessThan(COUNT);
  await expect(page.getByRole('button', { name: 'Note 001', exact: true })).toHaveCount(0);

  // The page is the height of the whole board, not of what is mounted.
  const fullHeight = await page.evaluate('document.documentElement.scrollHeight');
  expect(fullHeight as number).toBeGreaterThan(3000);

  await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
  await expect(page.getByRole('button', { name: 'Note 001', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: newest, exact: true })).toHaveCount(0);
  expect(await cards.count()).toBeLessThan(COUNT);
  // Scrolling did not change the board's height (no jump as cards mount).
  const heightAfter = (await page.evaluate('document.documentElement.scrollHeight')) as number;
  expect(Math.abs(heightAfter - (fullHeight as number))).toBeLessThan(300);

  // And back to the top.
  await page.evaluate('window.scrollTo(0, 0)');
  await expect(page.getByRole('button', { name: newest, exact: true })).toBeVisible();
});

test('j walks the keyboard focus down into cards that were not mounted', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  for (let i = 1; i <= 70; i++) {
    const res = await context.request.post('/api/notes', {
      data: { title: `Walk ${String(i).padStart(3, '0')}`, bodyHtml: '<p>x</p>' },
    });
    expect(res.ok()).toBeTruthy();
  }
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Walk 070', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Walk 001', exact: true })).toHaveCount(0);

  // The composer takes the focus on load; j belongs to the board.
  await page.evaluate('document.activeElement && document.activeElement.blur()');
  // Reading order is newest first: the first j lands on Walk 070, 69 more on Walk 001.
  await page.keyboard.press('j');
  await expect(page.getByRole('button', { name: 'Walk 070', exact: true })).toBeFocused();
  for (let i = 0; i < 69; i++) await page.keyboard.press('j');
  const last = page.getByRole('button', { name: 'Walk 001', exact: true });
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
});
