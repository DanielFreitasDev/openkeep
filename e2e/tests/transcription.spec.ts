import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  signUpFreshUser,
} from './helpers.js';
import { STUB_TRANSCRIPT, TRANSCRIBE_STUB_URL } from './media-env.js';
import { toneWav } from './wav.js';

/**
 * Audio transcription, an OpenKeep extra: the API sends each recording to the
 * transcription endpoint the instance names (here the stub in
 * transcribe-stub.ts, which "hears" STUB_TRANSCRIPT), stores the words on the
 * attachment and folds them into search. Recordings come from Chromium's fake
 * capture device, as in audio.spec.ts.
 */
test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

const setStub = async (page: Page, mode: 'ok' | 'fail') => {
  const res = await page.request.post(`${TRANSCRIBE_STUB_URL}/__mode/${mode}`);
  expect(res.ok()).toBeTruthy();
};

async function recordInto(page: Page, title: string) {
  await composeNote(page, { title, body: 'voice memo' });
  await openNoteCard(page, title);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Record audio' }).click();
  await expect(dialog.getByText('0:01')).toBeVisible();
  await dialog.getByRole('button', { name: 'Stop' }).click();
  await expect(dialog.locator('audio')).toHaveAttribute('src', /\/api\/attachments\//);
  return dialog;
}

test.afterEach(async ({ page }) => {
  await setStub(page, 'ok');
});

test.describe('with extras on', () => {
  test.beforeEach(async ({ context, page }) => {
    await signUpFreshUser(context);
    await enableExtras(context);
    await page.goto('/');
    await expect(page.getByLabel('Take a note…')).toBeVisible();
  });

  test('a recording gets a transcript under its player, and search finds a spoken word', async ({
    page,
  }) => {
    const dialog = await recordInto(page, 'Errands');
    const toggle = dialog.getByRole('button', { name: 'Show transcript' });
    await toggle.click();
    await expect(dialog.getByRole('button', { name: 'Hide transcript' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const panel = dialog.getByRole('region', { name: 'Transcript' });
    await expect(panel.getByText(STUB_TRANSCRIPT)).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press('Escape');

    const search = page.getByRole('textbox', { name: 'Search' });
    await search.click();
    await search.fill('pitanga');
    await expect(cardByTitle(page, 'Errands')).toBeVisible();
  });

  test('a failed transcription says so, Try again recovers it, and Remove takes it away', async ({
    page,
  }) => {
    await setStub(page, 'fail');
    const dialog = await recordInto(page, 'Shaky');
    await dialog.getByRole('button', { name: 'Show transcript' }).click();
    const panel = dialog.getByRole('region', { name: 'Transcript' });
    await expect(panel.getByText("Couldn't transcribe this recording.")).toBeVisible({
      timeout: 20_000,
    });

    await setStub(page, 'ok');
    await panel.getByRole('button', { name: 'Try again' }).click();
    await expect(panel.getByText(STUB_TRANSCRIPT)).toBeVisible({ timeout: 20_000 });

    await panel.getByRole('button', { name: 'Remove transcript' }).click();
    await expect(panel.getByText('No transcript yet.')).toBeVisible();
    await expect(panel.getByText(STUB_TRANSCRIPT)).toHaveCount(0);
    // It stays removed, also after a reload.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.reload();
    await openNoteCard(page, 'Shaky');
    await page.getByRole('dialog').getByRole('button', { name: 'Show transcript' }).click();
    const again = page.getByRole('dialog').getByRole('region', { name: 'Transcript' });
    await expect(again.getByText('No transcript yet.')).toBeVisible();
    await expect(again.getByRole('button', { name: 'Transcribe' })).toBeVisible();
  });
});

test('without extras there is no transcript control (Keep shows none)', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  // Recording is an extra too, so the memo arrives the way Keep's own would:
  // already on the note (uploaded here through the API).
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await composeNote(page, { title: 'Imported memo', body: 'from the phone' });
  const notes = (await (await page.request.get('/api/notes')).json()) as {
    id: string;
    title: string;
  }[];
  const note = notes.find((n) => n.title === 'Imported memo')!;
  const up = await page.request.post(`/api/notes/${note.id}/audio`, {
    multipart: { file: { name: 'memo.wav', mimeType: 'audio/wav', buffer: toneWav(1) } },
  });
  expect(up.status()).toBe(201);
  await page.reload();
  await openNoteCard(page, 'Imported memo');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Show transcript' })).toHaveCount(0);
});
