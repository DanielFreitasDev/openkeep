import { expect, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  signUpFreshUser,
} from './helpers.js';

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('set preset reminder → chip appears; reminders view lists it; delete clears', async ({
  page,
}) => {
  await composeNote(page, { title: 'Call mom', body: 'weekly call' });

  await cardRootByTitle(page, 'Call mom').hover();
  await cardRootByTitle(page, 'Call mom').getByRole('button', { name: 'Remind me' }).click();
  await page.getByRole('menuitem', { name: 'Tomorrow' }).click();

  const chip = cardRootByTitle(page, 'Call mom').getByRole('button', { name: /^Task set for / });
  await expect(chip).toBeVisible();

  // Reminders view lists the note.
  await page.getByRole('link', { name: 'Reminders' }).click();
  await expect(cardByTitle(page, 'Call mom')).toBeVisible();

  // Edit → delete via the chip: it opens "Pick date & time", whose back arrow reaches the menu.
  await cardRootByTitle(page, 'Call mom').hover();
  await chip.click();
  await page.getByRole('button', { name: 'Go back' }).click();
  await page.getByRole('menuitem', { name: 'Delete reminder' }).click();
  await expect(chip).toHaveCount(0);
  await expect(page.getByText('Notes with upcoming reminders appear here')).toBeVisible();
});

test("REM-02: Keep's task chip — its name, the prefilled picker on click, and its ×", async ({
  page,
}) => {
  await composeNote(page, { title: 'Call mom', body: 'weekly call' });
  const card = cardRootByTitle(page, 'Call mom');
  await card.hover();
  await card.getByRole('button', { name: 'Remind me' }).click();
  await page.getByRole('menuitem', { name: 'Tomorrow' }).click();

  // Measured on keep.google.com: "Task set for Tomorrow, 8:00 AM", showing "Tomorrow, 8:00 AM".
  const chip = card.getByRole('button', { name: 'Task set for Tomorrow, 8:00 AM' });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveText('Tomorrow, 8:00 AM');

  // A click opens "Pick date & time" straight away, filled with the reminder's values.
  await chip.click();
  await expect(page.getByText('Pick date & time', { exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Tomorrow' })).toHaveCount(0);
  const tomorrow = new Date(Date.now() + 86_400_000);
  const shortDate = new Intl.DateTimeFormat('en', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(tomorrow);
  await expect(page.getByText(shortDate)).toBeVisible();
  await expect(page.getByText('8:00 AM', { exact: true })).toBeVisible();
  await expect(page.getByText('Does not repeat')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Go back' })).toBeVisible();
  await page.keyboard.press('Escape');

  // The × is named after the note, and deletes the reminder.
  await card.hover();
  await card.getByRole('button', { name: 'Delete task for Call mom' }).click();
  await expect(chip).toHaveCount(0);
});

test('custom date & time with recurrence shows recurring chip in editor', async ({ page }) => {
  await composeNote(page, { title: 'Water plants', body: 'the ficus is thirsty' });
  await cardByTitle(page, 'Water plants').click();

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Remind me' }).click();
  await page.getByRole('menuitem', { name: 'Pick date & time' }).click();

  // Keep's three fields: the day from the calendar, a custom time, a weekly repeat.
  const future = new Date(Date.now() + 48 * 3600 * 1000);
  const longDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' }).format(future);
  await page.getByRole('button', { name: 'Date options' }).click();
  if ((await page.getByRole('button', { name: longDate }).count()) === 0) {
    await page.getByRole('button', { name: 'Next month' }).click();
  }
  await page.getByRole('button', { name: longDate }).click();
  await page.getByRole('button', { name: 'Time options' }).click();
  await page.getByRole('menuitem', { name: 'Custom' }).click();
  await page.getByLabel('Add a time').fill('09:30');
  await page.getByRole('button', { name: 'Repeat options' }).click();
  await page.getByRole('menuitem', { name: 'Weekly' }).click();
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(dialog.getByRole('button', { name: /^Task set for / })).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(
    cardRootByTitle(page, 'Water plants').getByRole('button', { name: /^Task set for / }),
  ).toBeVisible();
});

test('calendar feed: create the link, it serves the reminder, revoking kills it', async ({
  context,
  page,
  playwright,
}) => {
  // The calendar feed is an OpenKeep extra.
  await enableExtras(context);
  await page.reload();
  await composeNote(page, { title: 'Dentist', body: 'bring the card' });
  await cardRootByTitle(page, 'Dentist').hover();
  await cardRootByTitle(page, 'Dentist').getByRole('button', { name: 'Remind me' }).click();
  await page.getByRole('menuitem', { name: 'Tomorrow' }).click();
  await expect(
    cardRootByTitle(page, 'Dentist').getByRole('button', { name: /^Task set for / }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Create feed link' }).click();

  const field = page.getByLabel('Calendar feed URL');
  await expect(field).toBeVisible();
  const url = await field.inputValue();
  expect(url).toMatch(/\/api\/calendar\/[A-Za-z0-9_-]+\.ics$/);

  // Fetched with no session at all — the token in the path is the credential.
  const anonymous = await playwright.request.newContext();
  const feed = await anonymous.get(url);
  expect(feed.status()).toBe(200);
  expect(feed.headers()['content-type']).toContain('text/calendar');
  const body = await feed.text();
  expect(body).toContain('BEGIN:VCALENDAR');
  expect(body).toContain('SUMMARY:Dentist');

  // Hidden by default once reopened: the URL is a secret.
  await page.getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByRole('button', { name: 'Create feed link' })).toBeVisible();
  expect((await anonymous.get(url)).status()).toBe(404);
  await anonymous.dispose();
});

test('the Reminders page composer starts every note with a reminder, as Keep does', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'Reminders' }).click();
  await expect(page.getByText('Notes with upcoming reminders appear here')).toBeVisible();
  await page.getByLabel('Take a note…').click();

  // The reminder is already there, and with it Keep offers Archive.
  const composer = page.locator('[data-no-marquee]').first();
  await expect(composer.getByRole('button', { name: /^Task set for / })).toBeVisible();
  await expect(composer.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();

  // A reminder alone is content: closing keeps the note.
  await composer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('[data-note-id]')).toHaveCount(1);
  await expect(
    page.locator('[data-note-id]').getByRole('button', { name: /^Task set for / }),
  ).toBeVisible();
});

test('on the board, the composer offers Archive only once a reminder is set', async ({ page }) => {
  await page.getByLabel('Take a note…').click();
  const composer = page.locator('[data-no-marquee]').first();
  await expect(composer.getByRole('button', { name: 'Archive', exact: true })).toHaveCount(0);
  await composer.getByRole('button', { name: 'Remind me' }).click();
  await page.getByRole('menuitem', { name: 'Tomorrow' }).click();
  await expect(composer.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
});
