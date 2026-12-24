import type { BrowserContext, Page, Route } from '@playwright/test';
import { chromium, devices, expect, test } from '@playwright/test';
import {
  cardRootByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';
import { goOffline, goOnline, installOfflineSwitch, serverNote } from './local-data.js';

/**
 * Media added offline (DECISIONS #63): pictures and recordings are kept as
 * blobs in the account's IndexedDB database with the outbox, shown from the
 * local copy, and uploaded exactly once — across a browser restart, an
 * interrupted upload, a full browser and a full account.
 */

// 1x1 red PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const MEDIA_ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
const UPLOADS = /\/api\/notes\/[^/]+\/(attachments|audio|files)(\?|$)/;

async function addImage(page: Page) {
  const dialog = page.getByRole('dialog');
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Add image' }).click();
  await (await chooser).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: PNG });
}

test.describe('across a browser restart', () => {
  test('an image and a recording added offline survive a restart, show locally, and upload once', async ({
    baseURL,
  }, testInfo) => {
    const profile = testInfo.outputPath('profile');
    const launch = async () => {
      const ctx = await chromium.launchPersistentContext(profile, {
        ...devices['Desktop Chrome'],
        baseURL,
        locale: 'en-US',
        permissions: ['microphone'],
        args: MEDIA_ARGS,
      });
      await installOfflineSwitch(ctx);
      return ctx;
    };

    // --- first run: compose online, then add media offline.
    let ctx: BrowserContext = await launch();
    await signUpFreshUser(ctx);
    await enableExtras(ctx); // recording, and writing offline at all, are OpenKeep extras
    let page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto('/');
    await composeNote(page, { title: 'Trip media', body: 'photos and a voice memo' });

    await goOffline(ctx, page);
    await openNoteCard(page, 'Trip media');
    const dialog = page.getByRole('dialog');
    await addImage(page);
    await expect(dialog.locator('img[src^="blob:"]')).toBeVisible();
    await dialog.getByRole('button', { name: 'Record audio' }).click();
    await expect(dialog.getByText('0:01')).toBeVisible();
    await dialog.getByRole('button', { name: 'Stop' }).click();
    await expect(dialog.locator('audio')).toHaveAttribute('src', /^blob:/);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    // The thumbnail on the card comes from the local blob too.
    await expect(cardRootByTitle(page, 'Trip media').locator('img[src^="blob:"]')).toBeVisible();
    expect((await serverNote(ctx, 'Trip media'))?.attachments).toEqual([]);
    await page.waitForTimeout(500); // let the queue's IndexedDB writes settle
    await ctx.close();

    // --- second run: the browser comes back; the first upload attempts are
    // cut off after the server has stored them (the response never arrives).
    ctx = await launch();
    const attempts = new Map<string, number>();
    let hold = true;
    await ctx.route(UPLOADS, async (route: Route) => {
      if (hold) return route.abort('internetdisconnected');
      const key = route.request().url().replace(/\?.*/, '');
      const n = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, n);
      if (n === 1) {
        await route.fetch(); // the server stores it…
        return route.abort('connectionreset'); // …and the answer is lost.
      }
      return route.continue();
    });
    page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto('/');
    await expect(cardRootByTitle(page, 'Trip media').locator('img[src^="blob:"]')).toBeVisible();

    hold = false;
    await page.evaluate(`window.dispatchEvent(new Event('online'))`);
    await expect
      .poll(
        async () =>
          (await serverNote(ctx, 'Trip media'))?.attachments.map((a) => a.kind).sort() ?? [],
        { timeout: 30_000 },
      )
      .toEqual(['audio', 'image']);
    // Every upload is retried after its lost answer — and still stored once.
    await expect
      .poll(() => attempts.size === 2 && [...attempts.values()].every((n) => n >= 2), {
        timeout: 30_000,
      })
      .toBe(true);
    await expect(cardRootByTitle(page, 'Trip media').locator('img[src^="blob:"]')).toHaveCount(0);
    expect((await serverNote(ctx, 'Trip media'))?.attachments).toHaveLength(2);
    await expect(
      cardRootByTitle(page, 'Trip media').locator('img[src*="/api/attachments/"]'),
    ).toBeVisible();
    await ctx.close();
  });
});

test.describe('storage limits', () => {
  test.beforeEach(async ({ context, page }) => {
    await installOfflineSwitch(context);
    await signUpFreshUser(context);
    await enableExtras(context); // adding a picture offline is an OpenKeep extra
    await page.goto('/');
    await expect(page.getByLabel('Take a note…')).toBeVisible();
  });

  test('a browser out of storage says so, keeps the picture in the page and still uploads it', async ({
    context,
    page,
  }) => {
    // Every write of a media blob fails the way a full origin does.
    await page.evaluate(`(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (value && value.blob instanceof Blob) {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        }
        return put.call(this, value, key);
      };
    })()`);
    await composeNote(page, { title: 'Full disk', body: 'x' });
    await goOffline(context, page);
    await openNoteCard(page, 'Full disk');
    await addImage(page);
    await expect(page.getByText(/This browser is out of storage/)).toBeVisible();
    await expect(page.getByRole('dialog').locator('img[src^="blob:"]')).toBeVisible();

    await goOnline(context, page);
    await expect
      .poll(async () => (await serverNote(context, 'Full disk'))?.attachments.length, {
        timeout: 15_000,
      })
      .toBe(1);
  });

  test('a full account says so and keeps the picture until it can upload', async ({
    context,
    page,
  }) => {
    await composeNote(page, { title: 'Over quota', body: 'x' });
    let full = true;
    await context.route(UPLOADS, (route) =>
      full
        ? route.fulfill({
            status: 413,
            contentType: 'application/problem+json',
            body: JSON.stringify({
              type: 'about:blank',
              title: 'Payload Too Large',
              status: 413,
              code: 'storage_quota_exceeded',
            }),
          })
        : route.continue(),
    );
    await openNoteCard(page, 'Over quota');
    await addImage(page);
    await expect(page.getByText(/Your storage is full/)).toBeVisible();
    // Not lost: still on the note, from the local copy.
    await expect(page.getByRole('dialog').locator('img[src^="blob:"]')).toBeVisible();
    await page.keyboard.press('Escape');
    expect((await serverNote(context, 'Over quota'))?.attachments).toEqual([]);

    // Space is freed; the next start uploads it.
    full = false;
    await page.reload();
    await expect
      .poll(async () => (await serverNote(context, 'Over quota'))?.attachments.length, {
        timeout: 15_000,
      })
      .toBe(1);
  });
});
