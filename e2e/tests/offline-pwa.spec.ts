import { expect, test } from '@playwright/test';
import { attachmentId, button, CANVAS, drawStroke, savedDrawing } from './drawing-helpers.js';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';
import {
  dumpLocalData,
  installOfflineSwitch,
  offlineSnackbar,
  serverNote,
  waitForLocalCopy,
} from './local-data.js';
import { toneWav } from './wav.js';

/**
 * Runs only in the `pwa` project: the production build served by `vite
 * preview` (:4173), so the real service worker is active and an OFFLINE
 * reload exercises precache + NetworkFirst reads + the draft paint — the
 * exact "wrote offline, reloaded, lost it" report.
 *
 * CDP quirk: after a reload of an SW-controlled page, emulated offline no
 * longer reflects in navigator.onLine (real OS offline does). The snackbar is
 * therefore asserted only before the reload, and reconnect goes through a
 * fresh reload — which is precisely the reported user flow.
 */

test('an edit made offline survives an offline reload and syncs after reconnect', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await enableExtras(context); // writing offline is an OpenKeep extra
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  // The e2e tsconfig is Node-flavored; Node's Navigator type has no serviceWorker.
  await page.evaluate(() =>
    (
      navigator as unknown as { serviceWorker: { ready: Promise<unknown> } }
    ).serviceWorker.ready.then(() => undefined),
  );
  // The first load is not SW-controlled (no clientsClaim); reload under control.
  await page.reload();
  await composeNote(page, { title: 'PWA offline', body: 'first' });
  // Fresh boot so the corpus GET (now including the note) lands in api-reads.
  await page.reload();
  await expect(cardByTitle(page, 'PWA offline')).toBeVisible();

  await context.setOffline(true);
  await expect(offlineSnackbar(page)).toBeVisible();

  await openNoteCard(page, 'PWA offline');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title', { exact: true }).fill('PWA offline edited');
  await page.waitForTimeout(900); // debounce flush → paused mutation → outbox write
  await dialog.getByRole('button', { name: 'Close' }).click();
  // The editor morphs back onto its card; reloading mid-morph would keep
  // ?note= in the URL and boot straight back into the editor.
  await expect(dialog).toHaveCount(0);

  // Reload while still offline: the SW serves the shell and the cached
  // corpus, and the local draft paints the edit over it — nothing is lost.
  await page.reload();
  await expect(cardByTitle(page, 'PWA offline edited')).toBeVisible({ timeout: 10_000 });

  // The reported scenario: the connection returns and the user reloads.
  await context.setOffline(false);
  await page.reload();
  await expect(cardByTitle(page, 'PWA offline edited')).toBeVisible({ timeout: 10_000 });

  await expect
    .poll(
      async () => {
        const res = await context.request.get('/api/notes');
        if (!res.ok()) return false;
        const notes = (await res.json()) as { title: string }[];
        return notes.some((n) => n.title === 'PWA offline edited');
      },
      { timeout: 20_000 },
    )
    .toBe(true);
});

/**
 * The OAuth provider sends the browser back with a top-level NAVIGATION to
 * /api/auth/callback/…. A navigation fallback without a denylist answers that
 * from the precached shell, and the router — which has no such route — renders
 * "Not Found": social sign-in breaks for every SW-controlled client while the
 * server is perfectly healthy. Any server response proves the worker stood
 * aside; the redirect to the auth error page is the one the server gives for a
 * state that was never issued.
 */
test('a top-level navigation to /api is not swallowed by the service worker', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.evaluate(() =>
    (
      navigator as unknown as { serviceWorker: { ready: Promise<unknown> } }
    ).serviceWorker.ready.then(() => undefined),
  );
  // The first load is not SW-controlled (no clientsClaim); reload under control.
  await page.reload();

  await page.goto('/api/auth/callback/google?state=not-a-real-state&code=not-a-real-code');

  expect(page.url()).toContain('/api/auth/error');
  await expect(page.getByText('Not Found')).toHaveCount(0);
});

/**
 * The shortcut URLs live in the manifest but are handled by the SPA router —
 * two places that drift apart silently. This pins them to each other; the
 * behaviour behind each URL is covered in notes-core.
 */
test('the built manifest exposes the create shortcuts', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.ok()).toBeTruthy();
  const manifest = (await res.json()) as { shortcuts?: { name: string; url: string }[] };

  expect(manifest.shortcuts?.map((s) => s.url)).toEqual([
    '/?compose=text',
    '/?compose=list',
    '/?drawing=new',
  ]);
});

/**
 * Local-first with the real service worker (DECISIONS #63): an offline reload
 * and a brand-new tab opened offline both boot from the account's IndexedDB
 * copy, search it, take new writes, and replay everything on reconnect; the
 * sign-out afterwards leaves no API response of the account in the worker's
 * caches. `navigator.onLine` is pinned by the offline switch because of the
 * CDP quirk described above.
 */
test('offline: reload and a fresh tab boot from the local copy, search, write, and sync later', async ({
  context,
  page,
}) => {
  // Two boots, a second tab and a replay: longer than the default budget.
  test.setTimeout(90_000);
  await installOfflineSwitch(context);
  await signUpFreshUser(context);
  await enableExtras(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await page.evaluate(() =>
    (
      navigator as unknown as { serviceWorker: { ready: Promise<unknown> } }
    ).serviceWorker.ready.then(() => undefined),
  );
  await page.reload();
  await composeNote(page, { title: 'PWA alpha', body: 'first body' });
  await composeNote(page, { title: 'PWA beta', body: 'second body' });
  await waitForLocalCopy(page, 'second body');

  await context.setOffline(true);
  await page.evaluate(
    `sessionStorage.setItem('__e2e_offline', '1'); window.dispatchEvent(new Event('offline'))`,
  );
  await page.reload();
  await expect(cardByTitle(page, 'PWA alpha')).toBeVisible();

  // Writes after an offline cold start.
  await openNoteCard(page, 'PWA alpha');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title', { exact: true }).fill('PWA alpha edited');
  await page.waitForTimeout(900);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  await cardRootByTitle(page, 'PWA beta').hover();
  await cardRootByTitle(page, 'PWA beta')
    .getByRole('button', { name: 'Archive', exact: true })
    .click();
  await composeNote(page, { title: 'PWA born offline', body: 'made with no network' });
  await waitForLocalCopy(page, 'made with no network');

  // Search runs on the local corpus.
  await page.getByRole('textbox', { name: 'Search' }).fill('network');
  await expect(cardByTitle(page, 'PWA born offline')).toBeVisible();
  await expect(cardByTitle(page, 'PWA alpha edited')).toHaveCount(0);

  // A brand-new tab, still offline.
  const tab = await context.newPage();
  await tab.addInitScript(`sessionStorage.setItem('__e2e_offline', '1')`);
  await tab.goto('/');
  await expect(cardByTitle(tab, 'PWA alpha edited')).toBeVisible({ timeout: 15_000 });
  await expect(cardByTitle(tab, 'PWA born offline')).toBeVisible();
  await expect(cardByTitle(tab, 'PWA beta')).toHaveCount(0);
  await tab.close();

  // Back online: everything reaches the server.
  await context.setOffline(false);
  await page.evaluate(
    `sessionStorage.removeItem('__e2e_offline'); window.dispatchEvent(new Event('online'))`,
  );
  await expect
    .poll(
      async () => {
        const [alpha, beta, born] = await Promise.all([
          serverNote(context, 'PWA alpha edited'),
          serverNote(context, 'PWA beta'),
          serverNote(context, 'PWA born offline'),
        ]);
        return { alpha: !!alpha, betaArchived: beta?.archived ?? false, born: !!born };
      },
      { timeout: 20_000 },
    )
    .toEqual({ alpha: true, betaArchived: true, born: true });

  // Sign out: nothing of the account is left, the worker's caches included.
  // The dev API does not trust the preview's origin for its sign-out route
  // (403), so its server half is played here by dropping the cookie; the local
  // half — what the menu item wipes — is the subject of this test.
  await context.route('**/api/auth/sign-out', async (route) => {
    await context.clearCookies();
    await route.fulfill({ status: 200, json: { success: true } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'OpenKeep account' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const left = JSON.parse(await dumpLocalData(page)) as {
    databases: Record<string, unknown>;
    caches: Record<string, string[]>;
  };
  expect(Object.keys(left.databases).filter((n) => n.startsWith('openkeep-account-'))).toEqual([]);
  expect(Object.keys(left.caches).filter((n) => n === 'api-reads' || n === 'attachments')).toEqual(
    [],
  );
  expect(JSON.stringify(left)).not.toContain('PWA alpha');
});

/**
 * The address bar is Keep's (`/#archive`, `/#NOTE/<id>`, `/u/0/#home`). The
 * worker only ever sees the path — the fragment never leaves the browser — so
 * an offline reload of any of them must come back from the precached shell and
 * land on the same screen, not on a network error.
 */
test('fragment addresses reload offline from the app shell', async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await page.evaluate(() =>
    (
      navigator as unknown as { serviceWorker: { ready: Promise<unknown> } }
    ).serviceWorker.ready.then(() => undefined),
  );
  await page.reload();
  await composeNote(page, { title: 'Offline fragment', body: 'still here' });
  // A fresh boot, so the corpus lands in the api-reads cache.
  await page.reload();
  await expect(cardByTitle(page, 'Offline fragment')).toBeVisible();

  await openNoteCard(page, 'Offline fragment');
  await expect(page.getByRole('dialog')).toBeVisible();
  const noteAddress = await page.evaluate<string>('location.hash');
  expect(noteAddress).toMatch(/^#NOTE\/[0-9a-f-]{36}$/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('link', { name: 'Archive' }).click();
  await expect(page).toHaveURL(/\/#archive$/);

  await context.setOffline(true);
  await page.reload();
  await expect(page).toHaveURL(/\/#archive$/);
  await expect(page.getByText('Your archived notes appear here')).toBeVisible({ timeout: 10_000 });

  // A note address, typed into the bar while offline, opens the editor.
  await page.goto('/u/0/');
  await page.evaluate(`location.hash = ${JSON.stringify(noteAddress)}`);
  await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Offline fragment');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/u\/0\/#home$/);
  await context.setOffline(false);
});

/**
 * A player asks for a recording in parts, and the worker's cache keeps whole
 * files only: what was opened online has to play offline, from any point.
 */
test('a recording opened online plays offline, from any point of it', async ({ context, page }) => {
  await signUpFreshUser(context);
  const created = await context.request.post('/api/notes', {
    data: { title: 'Kept memo', bodyHtml: '<p>from the phone</p>' },
  });
  const { id } = (await created.json()) as { id: string };
  const sent = await context.request.post(`/api/notes/${id}/audio`, {
    multipart: { file: { name: 'm.wav', mimeType: 'audio/wav', buffer: toneWav(60) } },
  });
  expect(sent.status()).toBe(201);
  await page.goto('/');
  await page.evaluate(() =>
    (
      navigator as unknown as { serviceWorker: { ready: Promise<unknown> } }
    ).serviceWorker.ready.then(() => undefined),
  );
  await page.reload();
  await openNoteCard(page, 'Kept memo');
  const line = page.getByRole('dialog').getByRole('slider', { name: 'Playback position' });
  await expect(line).toHaveAttribute('aria-valuetext', '00:00 / 01:00');
  await expect
    .poll(() =>
      page.evaluate("caches.open('attachments').then((c) => c.keys()).then((k) => k.length)"),
    )
    .toBe(1);

  await context.setOffline(true);
  await page.reload();
  await expect(line).toHaveAttribute('aria-valuetext', '00:00 / 01:00', { timeout: 10_000 });
  const box = (await line.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
  await expect(line).toHaveAttribute('aria-valuetext', '00:45 / 01:00');
  await page.getByRole('dialog').getByRole('button', { name: 'Play', exact: true }).click();
  await expect(line).toHaveAttribute('aria-valuetext', /^00:4[67] \/ 01:00$/);
  await context.setOffline(false);
});

/**
 * The worker keeps what an attachment's address answers for a month. The ink
 * of a drawing changes with every visit, so its address has to change too: an
 * old copy opened again would be saved over the newer ink.
 */
test('a drawing opened again has the ink it was last left with, offline too', async ({
  context,
  page,
}) => {
  test.setTimeout(60_000);
  await installOfflineSwitch(context);
  await signUpFreshUser(context);
  await page.goto('/');
  await page.evaluate(() =>
    (
      navigator as unknown as { serviceWorker: { ready: Promise<unknown> } }
    ).serviceWorker.ready.then(() => undefined),
  );
  await page.reload();
  await button(page, 'New note with drawing').click();
  await expect(page.locator(CANVAS)).toBeVisible();
  await drawStroke(page, 0, -60);
  await button(page, 'Back').click();
  const dialog = page.getByRole('dialog');
  const picture = dialog.locator('img[src*="/api/attachments/"]');
  const id = await attachmentId(picture);
  const strokes = async () => (await savedDrawing(context, id)).strokes.length;
  await expect.poll(strokes).toBe(1);

  for (const visit of [2, 3]) {
    // Without what this page remembers of the drawing.
    await page.reload();
    await dialog.getByRole('button', { name: 'Edit drawing' }).click();
    await expect(page.locator(CANVAS)).toBeVisible();
    await expect(page.getByLabel('Loading…')).toHaveCount(0);
    await drawStroke(page, 0, visit * 40 - 60);
    await button(page, 'Back').click();
    await expect(dialog).toBeVisible();
    await expect.poll(strokes).toBe(visit);
  }

  // Sent from here, its ink was kept here: it opens without a connection,
  // with the rest of the note locked (Keep).
  await context.setOffline(true);
  await page.evaluate("sessionStorage.setItem('__e2e_offline', '1')");
  await page.reload();
  await expect(dialog.getByRole('button', { name: 'Remind me' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Edit drawing' }).click();
  await expect(page.locator(CANVAS)).toBeVisible();
  await drawStroke(page, 0, 120);
  await button(page, 'Back').click();
  await expect(dialog.getByRole('button', { name: 'Edit drawing' })).toBeVisible();
  await context.setOffline(false);
  expect(await strokes()).toBe(3);
  await page.evaluate(
    "sessionStorage.removeItem('__e2e_offline'); window.dispatchEvent(new Event('online'))",
  );
  await expect.poll(strokes).toBe(4);
});
