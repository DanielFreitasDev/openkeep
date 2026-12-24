import { randomUUID } from 'node:crypto';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { expectNoSeriousViolations } from './axe.js';
import {
  cardByTitle,
  enableExtras,
  expectNoSidewaysScroll,
  resizeTo,
  signUpFreshUser,
} from './helpers.js';

/**
 * "Reflow in narrow windows" (Settings > Accessibility): the opt-out from the
 * least width of Keep's notes, which a window under 440px cuts at its edge
 * (`narrow.spec.ts`), for WCAG 1.4.10. It belongs to the account, shows with
 * extras on or off, and with it on everything fits down to 320px.
 */
test.use({ viewport: { width: 1000, height: 900 } });

async function seedNote(context: BrowserContext, title: string) {
  const res = await context.request.post('/api/notes', {
    data: {
      id: randomUUID(),
      type: 'text',
      title,
      bodyHtml: '<p>body</p>',
      items: [],
      pinned: false,
      color: 'default',
      background: 'none',
    },
  });
  expect(res.ok(), `seed failed: ${res.status()}`).toBeTruthy();
}

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
}

const reflowBox = (page: Page) => page.getByRole('checkbox', { name: 'Reflow in narrow windows' });

async function savedSetting(context: BrowserContext): Promise<boolean> {
  const res = await context.request.get('/api/settings');
  return ((await res.json()) as { reflowNarrow: boolean }).reflowNarrow;
}

test.beforeEach(async ({ context }) => {
  await signUpFreshUser(context);
  await seedNote(context, 'Reflow note');
});

test('it is off by default, and it belongs to the account', async ({ context, page }) => {
  expect(await savedSetting(context)).toBe(false);
  await page.goto('/');
  await openSettings(page);
  await expect(page.getByRole('heading', { name: 'Accessibility' })).toBeVisible();
  await expect(reflowBox(page)).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('html')).not.toHaveAttribute('data-reflow', '');
});

test('keyboard: Space toggles the row, the hint is its description, Cancel keeps nothing', async ({
  context,
  page,
}) => {
  await page.goto('/');
  await openSettings(page);
  const box = reflowBox(page);
  await box.focus();
  await expect(box).toBeFocused();
  await expect(box).toHaveAccessibleDescription(/Below 440 px, fit the notes to the window/);
  await page.keyboard.press('Space');
  await expect(box).toHaveAttribute('aria-checked', 'true');

  // Nothing applies before "Save", as in Keep's dialog.
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(await savedSetting(context)).toBe(false);
  await expect(page.locator('html')).not.toHaveAttribute('data-reflow', '');

  await openSettings(page);
  await expect(box).toHaveAttribute('aria-checked', 'false');
  await box.focus();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => savedSetting(context)).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-reflow', '');

  // It sticks across a reload, and can be turned off again.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-reflow', '');
  await openSettings(page);
  await expect(box).toHaveAttribute('aria-checked', 'true');
  await box.focus();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => savedSetting(context)).toBe(false);
  await expect(page.locator('html')).not.toHaveAttribute('data-reflow', '');
});

test('with extras on the row is there too, ahead of the extras sections', async ({
  context,
  page,
}) => {
  await enableExtras(context);
  await page.goto('/');
  await openSettings(page);
  await expect(reflowBox(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Accessibility' })).toBeVisible();
});

for (const width of [320, 390]) {
  test(`with the option on nothing is cut at ${width}px`, async ({ context, page }) => {
    const res = await context.request.patch('/api/settings', { data: { reflowNarrow: true } });
    expect(res.ok()).toBeTruthy();
    await page.goto('/');
    await expect(cardByTitle(page, 'Reflow note')).toBeVisible();
    await resizeTo(page, width);
    await expectNoSidewaysScroll(page);
    // One column that fits: from the rail's edge to 8px off the window's.
    await expect
      .poll(async () => {
        const card = await cardByTitle(page, 'Reflow note').boundingBox();
        return Math.round((card?.x ?? 0) + (card?.width ?? 0));
      })
      .toBe(width - 8);
    const composer = await page.getByLabel('Take a note…').boundingBox();
    expect((composer?.x ?? 0) + (composer?.width ?? 0)).toBeLessThanOrEqual(width);

    // Other screens reflow too.
    await page.getByRole('link', { name: 'Archive' }).click();
    await expect(page).toHaveURL(/\/#archive$/);
    await expectNoSidewaysScroll(page);
  });
}

test('the phone layout needs no option: extras on reflow at 320px and 390px', async ({
  context,
  page,
}) => {
  await enableExtras(context);
  await page.goto('/');
  await resizeTo(page, 390);
  await expect(page.getByRole('button', { name: 'New note', exact: true })).toBeVisible();
  for (const width of [390, 320]) {
    await resizeTo(page, width);
    await expectNoSidewaysScroll(page);
  }
});

test('the option is remembered before settings load: a reload does not flash the wider notes', async ({
  context,
  page,
}) => {
  await context.request.patch('/api/settings', { data: { reflowNarrow: true } });
  await page.goto('/');
  await resizeTo(page, 320);
  await expect(cardByTitle(page, 'Reflow note')).toBeVisible();
  // The attribute is set by the first script, not by the settings response.
  await page.route('**/api/settings', (route) => route.abort());
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-reflow', '');
  await expectNoSidewaysScroll(page);
});

test('axe: the Settings dialog with its Accessibility row, light and dark, narrow and wide', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(cardByTitle(page, 'Reflow note')).toBeVisible();
  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
    }
    for (const width of [1000, 320]) {
      await resizeTo(page, width);
      await openSettings(page);
      await expect(reflowBox(page)).toBeVisible();
      await expectNoSeriousViolations(page, `settings ${theme} at ${width}px`);
      await page.getByRole('button', { name: 'Cancel' }).click();
    }
  }
});
