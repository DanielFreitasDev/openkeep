import { expect, type Page, test } from '@playwright/test';
import { signUpFreshUser } from './helpers.js';

test.use({
  launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] },
  viewport: { width: 1280, height: 800 },
});

// Chrome's computed pseudo-element styles omit :vertical. Sample the painted
// thumb and track, away from the inset shadows, on a page five screens tall.
async function scrollbarColors(page: Page) {
  const png = await page.screenshot({ clip: { x: 1275, y: 40, width: 1, height: 401 } });
  return page.evaluate(`(async () => {
    const image = new Image();
    image.src = 'data:image/png;base64,${png.toString('base64')}';
    await image.decode();
    const ctx = new OffscreenCanvas(1, 401).getContext('2d');
    ctx.drawImage(image, 0, 0);
    return [0, 400].map(y => Array.from(ctx.getImageData(0, y, 1, 1).data.slice(0, 3)));
  })()`);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`vertical page scrollbar in ${colorScheme} mode`, async ({ context, page }) => {
    await signUpFreshUser(context);
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    await expect(page.getByLabel('Take a note…')).toBeVisible();
    await page.evaluate("document.body.style.height = '4000px'");
    expect(await page.evaluate('innerWidth - document.documentElement.clientWidth')).toBe(12);

    const dark = colorScheme === 'dark';
    const track = dark ? [32, 33, 36] : [245, 245, 245];
    expect(await scrollbarColors(page)).toEqual([dark ? [99, 100, 102] : [196, 196, 196], track]);
    await page.mouse.move(1274, 40);
    expect(await scrollbarColors(page)).toEqual([dark ? [165, 166, 167] : [147, 147, 147], track]);
    await page.mouse.down();
    expect(await scrollbarColors(page)).toEqual([dark ? [199, 199, 200] : [122, 122, 122], track]);
    await page.mouse.up();
  });
}
