import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';
import { toneWav } from './wav.js';

/**
 * Chromium's fake capture device: a real `MediaRecorder` stream (a tone), so
 * what these tests upload is a genuine WebM/Opus recording rather than a
 * stubbed blob — the point being that the bytes survive the sniffer.
 *
 * `--use-fake-ui-for-media-stream` accepts the prompt: the fake device alone
 * is not enough, since headless Chromium never resolves the request without
 * it. That makes the accept path browser-wide (`launchOptions` cannot be
 * narrowed inside a `describe`), so the refusal below is stubbed at
 * `getUserMedia` instead — the branch under test is ours, not Chromium's.
 */
test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

/** Each recording of the open note has one. */
const playButton = (page: Page) =>
  page.getByRole('dialog').getByRole('button', { name: 'Play', exact: true });

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  // Recording in the browser is an OpenKeep extra (Keep web cannot record).
  await enableExtras(context);
  await page.goto('/');
  // "Loaded" reads differently per width: the composer is desktop-only, and
  // phones get the FAB in its place (the mobile groups below run at 390px).
  const mobile = (page.viewportSize()?.width ?? 0) < 768;
  await expect(
    mobile
      ? page.getByRole('button', { name: 'New note', exact: true })
      : page.getByLabel('Take a note…'),
  ).toBeVisible();
});

test('records audio into a note; the recording plays back and is searchable', async ({ page }) => {
  await composeNote(page, { title: 'Voice note', body: 'about the meeting' });
  await openNoteCard(page, 'Voice note');

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Record audio' }).click();

  // The bar is the whole recorder UI, and the mic button stands down while it
  // is up (one recording, one place to stop it).
  await expect(dialog.getByText('Recording…')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Record audio' })).toBeDisabled();
  await expect(dialog.getByText('0:01')).toBeVisible();

  await dialog.getByRole('button', { name: 'Stop' }).click();
  await expect(playButton(page)).toBeVisible();
  await expect(dialog.getByText('Recording…')).toHaveCount(0);

  await page.keyboard.press('Escape');

  // Search by type finds the note the way images already do.
  await page.getByRole('textbox', { name: 'Search' }).click();
  await page.getByRole('button', { name: 'Recordings' }).click();
  await expect(cardByTitle(page, 'Voice note')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();

  // What the browser recorded says nothing of its length; the player finds it out.
  await openNoteCard(page, 'Voice note');
  const line = dialog.getByRole('slider', { name: 'Playback position' });
  await expect(line).toHaveAttribute('aria-valuetext', /^00:00 \/ 00:0[1-9]$/);

  // Remove it again: the bin comes with the first play.
  await playButton(page).click();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(line).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('Keep’s player: one mark on the card, and in the note a line to any point', async ({
  context,
  page,
}) => {
  await context.request.patch('/api/settings', { data: { openkeepExtras: false } });
  const created = await context.request.post('/api/notes', {
    data: { title: 'From the phone', bodyHtml: '<p>two memos</p>' },
  });
  const { id } = (await created.json()) as { id: string };
  for (const seconds of [20, 65]) {
    const sent = await context.request.post(`/api/notes/${id}/audio`, {
      multipart: { file: { name: 'm.wav', mimeType: 'audio/wav', buffer: toneWav(seconds) } },
    });
    expect(sent.status()).toBe(201);
  }
  await page.reload();
  await expect(
    cardRootByTitle(page, 'From the phone').getByRole('img', { name: 'Recordings' }),
  ).toHaveCount(1);

  await openNoteCard(page, 'From the phone');
  await settledEditor(page);
  const dialog = page.getByRole('dialog');
  const line = dialog.getByRole('slider', { name: 'Playback position' });
  await expect(line.nth(0)).toHaveAttribute('aria-valuetext', '00:00 / 00:20');
  await expect(line.nth(1)).toHaveAttribute('aria-valuetext', '00:00 / 01:05');
  const download = dialog.getByRole('link', { name: 'Download Audio' });
  await expect(download).toHaveCount(0);

  await playButton(page).first().click();
  await expect(download).toHaveAttribute('download', 'recording.wav');
  await dialog.getByRole('button', { name: 'Pause' }).click();
  const box = (await line.nth(0).boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
  await expect(line.nth(0)).toHaveAttribute('aria-valuetext', '00:15 / 00:20');
  await line.nth(0).press('ArrowLeft');
  await expect(line.nth(0)).toHaveAttribute('aria-valuetext', '00:10 / 00:20');
  // It plays on from any point, and at the end it is back at the start.
  await page.mouse.click(box.x + box.width * 0.97, box.y + box.height / 2);
  await expect(line.nth(0)).toHaveAttribute('aria-valuetext', '00:19 / 00:20');
  await playButton(page).first().click();
  await expect(line.nth(0)).toHaveAttribute('aria-valuetext', '00:00 / 00:20');
  await expect(playButton(page)).toHaveCount(2);

  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(line).toHaveCount(1);
  const snackbar = page.locator('[data-snackbars]');
  await expect(snackbar.getByText('Audio deleted')).toBeVisible();
  await snackbar.getByRole('button', { name: 'Undo' }).click();
  await expect(line).toHaveCount(2);
});

test('discarding a take attaches nothing and leaves the note open', async ({ page }) => {
  await composeNote(page, { title: 'Nothing recorded' });
  await openNoteCard(page, 'Nothing recorded');

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Record audio' }).click();
  await expect(dialog.getByText('Recording…')).toBeVisible();
  await dialog.getByRole('button', { name: 'Discard' }).click();

  await expect(dialog.getByText('Recording…')).toHaveCount(0);
  await expect(playButton(page)).toHaveCount(0);
  // Discarding a take is not closing the note.
  await expect(dialog).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

/**
 * The FAB's "Recording" creates the note *before* the microphone is asked for,
 * so it is born empty and marked `new` — the state the editor discards on
 * close. A take has to count as content from the moment it exists, not from
 * the moment its upload acks, or closing the note straight after Stop deletes
 * the note the recording is still on its way to.
 */
test.describe('recording from the FAB (mobile)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a take made and closed while still uploading keeps its note', async ({ page }) => {
    // Hold the upload open so the close genuinely happens mid-flight.
    // `*` after `audio`: queued uploads carry their attachment id (`?id=`).
    await page.route('**/api/notes/*/audio*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });

    await page.getByRole('button', { name: 'New note' }).click();
    await page.getByRole('button', { name: 'Recording' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Recording…')).toBeVisible();
    // Let the take carry actual audio: Stop on the way up produces a bare
    // container and is refused before it ever reaches the route.
    await expect(dialog.getByText('0:01')).toBeVisible();

    // The upload's own answer is the assertion: a 201 means the note was still
    // there when the recording arrived. A discarded note answers 404.
    const uploaded = page.waitForResponse((r) => r.url().includes('/audio'));
    await dialog.getByRole('button', { name: 'Stop' }).click();
    await dialog.getByRole('button', { name: 'Back', exact: true }).click();
    expect((await uploaded).status()).toBe(201);

    await page.reload();
    await expect(
      page.locator('[data-note-id]').getByRole('img', { name: 'Recordings' }),
    ).toBeVisible();
  });

  test('the FAB arms the microphone once: the URL drops ?record, and a reload does not record', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'New note' }).click();
    await page.getByRole('button', { name: 'Recording' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Recording…')).toBeVisible();
    await expect(page).not.toHaveURL(/[?&]record/);
    await expect(page).toHaveURL(/#NOTE\//);
    await expect(dialog.getByText('0:01')).toBeVisible();
    const uploaded = page.waitForResponse((r) => r.url().includes('/audio'));
    await dialog.getByRole('button', { name: 'Stop' }).click();
    expect((await uploaded).status()).toBe(201);

    await page.reload();
    await expect(playButton(page)).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Recording…')).toHaveCount(0);
  });

  test('"Add to note" in an open note offers the recorder', async ({ context, page }) => {
    const res = await context.request.post('/api/notes', {
      data: { title: 'Voice memo', bodyHtml: '<p>x</p>' },
    });
    expect(res.ok()).toBeTruthy();
    await page.reload();
    await openNoteCard(page, 'Voice memo');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Add to note' }).click();
    await page.getByRole('button', { name: 'Record audio' }).click();
    await expect(dialog.getByText('Recording…')).toBeVisible();
    await expect(dialog.getByText('0:01')).toBeVisible();
    const uploaded = page.waitForResponse((r) => r.url().includes('/audio'));
    await dialog.getByRole('button', { name: 'Stop' }).click();
    expect((await uploaded).status()).toBe(201);
    await expect(playButton(page)).toBeVisible();
  });
});

test.describe('microphone refused', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('refusing to record leaves no empty note behind', async ({ page }) => {
    // The refusal a person gives at the prompt, which this browser is launched
    // to accept: `NotAllowedError` is exactly what it rejects with. Browser
    // code as a string, like the other specs — the e2e package compiles
    // against Node's libs.
    await page.addInitScript(`
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    `);
    await page.reload();

    await page.getByRole('button', { name: 'New note' }).click();
    await page.getByRole('button', { name: 'Recording' }).click();

    await expect(page.getByText('OpenKeep needs permission to use the microphone')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Back', exact: true }).click();

    await page.reload();
    await expect(page.locator('[data-note-id]')).toHaveCount(0);
  });
});

test('a take stopped on the way up says so instead of failing an upload', async ({ page }) => {
  await composeNote(page, { title: 'Tapped twice' });
  await openNoteCard(page, 'Tapped twice');

  // Pressed by the page itself the moment it can be: from here the click may
  // take longer to arrive than the shortest recording does.
  await page.evaluate(`new MutationObserver((_, watch) => {
    const buttons = [...document.querySelectorAll('[role=dialog] button')];
    const stop = buttons.find((b) => b.textContent.trim() === 'Stop');
    if (!stop || stop.disabled) return;
    watch.disconnect();
    stop.click();
  }).observe(document.body, { subtree: true, childList: true, attributes: true })`);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Record audio' }).click();

  await expect(page.getByText('That recording was too short')).toBeVisible();
  await expect(playButton(page)).toHaveCount(0);
});

test('Escape cancels the recording before it cancels the note', async ({ page }) => {
  await composeNote(page, { title: 'Escape hatch' });
  await openNoteCard(page, 'Escape hatch');

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Record audio' }).click();
  await expect(dialog.getByText('Recording…')).toBeVisible();

  await dialog.getByRole('button', { name: 'Discard' }).focus();
  await page.keyboard.press('Escape');
  await expect(dialog.getByText('Recording…')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(playButton(page)).toHaveCount(0);
});
