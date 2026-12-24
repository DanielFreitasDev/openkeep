import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  signUpFreshUser,
} from './helpers.js';

/**
 * The link is only worth anything to someone with no account, so the reader
 * side runs in a second context that never signs in — the note has to arrive
 * with nothing but the address, and stop arriving the moment it is revoked.
 */
test('public link: a stranger reads the note, revoking closes the door', async ({ browser }) => {
  const ownerCtx = await browser.newContext({ locale: 'en-US' });
  const readerCtx = await browser.newContext({ locale: 'en-US' });
  const owner = await ownerCtx.newPage();
  const reader = await readerCtx.newPage();

  await signUpFreshUser(ownerCtx, 'Link Owner');
  // Public links and file attachments are OpenKeep extras.
  await enableExtras(ownerCtx);
  await owner.goto('/');
  await expect(owner.getByLabel('Take a note…')).toBeVisible();
  await composeNote(owner, { title: 'Trip packing', body: 'sunscreen and a hat, see example.com' });

  // A file attachment is shared content, so it has to reach the reader too.
  await cardByTitle(owner, 'Trip packing').click();
  const chooser = owner.waitForEvent('filechooser');
  await owner.getByRole('dialog').getByRole('button', { name: 'Attach file' }).click();
  await (await chooser).setFiles({
    name: 'itinerary.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(64, 0x20)]),
  });
  await expect(owner.getByRole('link', { name: /itinerary\.pdf/ })).toBeVisible();
  await owner.keyboard.press('Escape');

  // The link lives in the Share dialog, next to the people half of sharing.
  await cardRootByTitle(owner, 'Trip packing').hover();
  await cardRootByTitle(owner, 'Trip packing')
    .getByRole('button', { name: 'Collaborator' })
    .click();
  await owner.getByRole('button', { name: 'Create link' }).click();

  const urlField = owner.getByLabel('Public link');
  await expect(urlField).toBeVisible();
  const url = await urlField.inputValue();
  expect(url).toMatch(/\/s\/[A-Za-z0-9_-]+$/);

  // A context with no session, no cookies, nothing but the address.
  await reader.goto(new URL(url).pathname);
  await expect(reader.getByRole('heading', { name: 'Trip packing' })).toBeVisible();
  await expect(reader.getByText('sunscreen and a hat')).toBeVisible();
  // An address in the text is a link for the reader too.
  await expect(reader.getByRole('link', { name: 'example.com' })).toHaveAttribute(
    'href',
    'http://example.com',
  );
  await expect(reader.getByText('View only')).toBeVisible();
  // The document downloads through the same token, with no session anywhere.
  const chip = reader.getByRole('link', { name: /itinerary\.pdf/ });
  await expect(chip).toBeVisible();
  const bytes = await reader.request.get((await chip.getAttribute('href')) ?? '');
  expect(bytes.status()).toBe(200);
  expect(bytes.headers()['content-disposition']).toContain('itinerary.pdf');
  // Read-only means read-only: none of the editor's surface travels.
  await expect(reader.getByLabel('Title')).toHaveCount(0);
  await expect(reader.getByRole('button', { name: 'Collaborator' })).toHaveCount(0);

  await owner.getByRole('button', { name: 'Revoke link' }).click();
  await expect(owner.getByRole('button', { name: 'Create link' })).toBeVisible();

  await reader.reload();
  await expect(reader.getByText("This link isn't available")).toBeVisible();
});

test('public link: pictures are named by their place, and nothing about their files leaks', async ({
  browser,
}) => {
  const ownerCtx = await browser.newContext({ locale: 'en-US' });
  const readerCtx = await browser.newContext({ locale: 'en-US' });
  await signUpFreshUser(ownerCtx, 'Picture Owner');
  await enableExtras(ownerCtx);
  // Untitled on purpose: the page still has its one h1.
  const created = await ownerCtx.request.post('/api/notes', { data: { bodyHtml: '<p>beach</p>' } });
  const { id } = (await created.json()) as { id: string };
  // 1x1 PNGs under names that must not reach the reader.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  for (const name of ['home-address.png', 'passport.png']) {
    const up = await ownerCtx.request.post(`/api/notes/${id}/attachments`, {
      multipart: { file: { name, mimeType: 'image/png', buffer: png } },
    });
    expect(up.status()).toBe(201);
  }
  const link = await ownerCtx.request.post(`/api/notes/${id}/share-link`, {
    data: { expiresInDays: null },
  });
  const { url } = (await link.json()) as { url: string };

  const reader = await readerCtx.newPage();
  await reader.goto(new URL(url).pathname);
  await expect(reader.getByText('beach')).toBeVisible();
  await expect(reader.getByRole('img', { name: 'Image 1 of 2' })).toBeVisible();
  await expect(reader.getByRole('img', { name: 'Image 2 of 2' })).toBeVisible();
  await expect(reader.getByRole('heading', { level: 1, name: 'Untitled note' })).toBeAttached();
  const html = await reader.content();
  expect(html).not.toContain('home-address');
  expect(html).not.toContain('passport');
  await ownerCtx.close();
  await readerCtx.close();
});
