import { expect, type Locator, test } from '@playwright/test';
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

/**
 * REM-02's box, measured on keep.google.com on 2026-12-19 (an untitled one-line
 * note at 1440px, English and pt-BR alike): the card is 104px tall without a
 * chip and 138px with one; the text's line starts 12px under the card's top
 * edge; the pill is 30px high, 11px in and 60px down, with 12px corners at 8%
 * black and its time in Google Sans 11px medium #3c4043; hovering it narrows
 * the button by 5px and shows a 20px × 2px from the pill's end, at 54%, 87%
 * over a grey disc when pointed at. In the open note the chip and "Edited"
 * share the last row, centred on one line.
 */
test("REM-02: the chip's box and place are Keep's, on the card and in the note", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const make = async (text: string) => {
    const res = await context.request.post('/api/notes', {
      data: { type: 'text', bodyHtml: `<p>${text}</p>` },
    });
    expect(res.ok()).toBeTruthy();
    return (await res.json()) as { id: string };
  };
  await make('Plain line');
  const timed = await make('Timed line');
  const reminder = await context.request.put(`/api/notes/${timed.id}/reminder`, {
    data: { remindAt: new Date(Date.now() + 3 * 86_400_000).toISOString(), timezone: 'UTC' },
  });
  expect(reminder.ok()).toBeTruthy();
  await page.reload();
  await page.mouse.move(1400, 880);

  const cardOf = (text: string) => page.locator('[data-note-id]').filter({ hasText: text });
  const box = async (l: Locator) => {
    const b = await l.boundingBox();
    if (!b) throw new Error('not laid out');
    return b;
  };
  const plain = await box(cardOf('Plain line'));
  expect(plain.height).toBeCloseTo(104, 0);
  const card = await box(cardOf('Timed line'));
  expect(card.height).toBeCloseTo(138, 0);
  const line = await box(cardOf('Timed line').locator('p', { hasText: 'Timed line' }));
  expect(line.y - card.y).toBeCloseTo(13, 0); // the 1px edge, then 12px

  const pillLocator = cardOf('Timed line').locator('[data-reminder-chip]');
  const pill = await box(pillLocator);
  expect(pill.x - card.x).toBeCloseTo(11, 0);
  expect(pill.y - card.y).toBeCloseTo(60, 0);
  expect(pill.height).toBeCloseTo(30, 0);
  await expect(pillLocator).toHaveCSS('border-radius', '12px');
  await expect(pillLocator).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.08)');
  const trigger = cardOf('Timed line').getByRole('button', { name: /^Task set for / });
  const rest = await box(trigger);
  expect(rest.height).toBeCloseTo(24, 0);
  expect(rest.width).toBeCloseTo(pill.width - 6, 0);
  const time = trigger.locator('span').last();
  await expect(time).toHaveCSS('font-size', '11px');
  await expect(time).toHaveCSS('font-weight', '500');
  await expect(time).toHaveCSS('color', 'rgb(60, 64, 67)');

  await trigger.hover();
  await expect.poll(async () => (await box(trigger)).width).toBeCloseTo(pill.width - 11, 0);
  const x = cardOf('Timed line').getByRole('button', { name: /^Delete task for Timed line$/ });
  await expect(x).toHaveCSS('opacity', '0.54');
  const xb = await box(x);
  expect(xb.width).toBeCloseTo(20, 0);
  expect(xb.x + xb.width).toBeCloseTo(pill.x + pill.width - 2, 0);
  expect(xb.y - pill.y).toBeCloseTo(5, 0);
  await x.hover();
  await expect(x).toHaveCSS('opacity', '0.87');
  await expect(x).toHaveCSS('background-color', 'rgba(95, 99, 104, 0.157)');
  await expect(x).toHaveAttribute('data-tooltip', 'Delete task');

  // In the note: one row with "Edited", 10px in, the toolbar 10px under the pill.
  await page.mouse.move(1400, 880);
  await cardOf('Timed line')
    .getByRole('button', { name: 'Open note' })
    .click({ position: { x: 40, y: 20 } });
  const dialog = page.getByRole('dialog');
  // Measured once the note has finished growing out of its card.
  await expect.poll(async () => (await box(dialog)).width).toBeCloseTo(600, 0);
  await page.waitForTimeout(400);
  const edPill = await box(dialog.locator('[data-reminder-chip]'));
  const frame = await box(dialog);
  expect(edPill.x - frame.x).toBeCloseTo(11, 0);
  const edited = await box(dialog.getByText(/^Edited /));
  expect(edited.y + edited.height / 2).toBeCloseTo(edPill.y + edPill.height / 2, 0);
  const tools = await box(dialog.getByRole('button', { name: 'Formatting options' }));
  expect(tools.y - (edPill.y + edPill.height)).toBeCloseTo(10, 0);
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

  const chip = { name: /^Recurring task set for / };
  await expect(dialog.getByRole('button', chip)).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(cardRootByTitle(page, 'Water plants').getByRole('button', chip)).toBeVisible();
});

test("a reminder for the whole day: Keep's slot, the chip's date alone, and the way back", async ({
  page,
}) => {
  await composeNote(page, { title: 'Birthday', body: 'buy a cake' });
  const card = cardRootByTitle(page, 'Birthday');
  await card.hover();
  await card.getByRole('button', { name: 'Remind me' }).click();
  await page.getByRole('menuitem', { name: 'Pick date & time' }).click();

  // Keep's list, measured on 2026-12-22: "All day" between "Night" and "Custom".
  await page.getByRole('button', { name: 'Time options' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([
    /^Morning/,
    /^Afternoon/,
    /^Evening/,
    /^Night/,
    'All day',
    'Custom',
  ]);
  await page.getByRole('menuitem', { name: 'All day' }).click();
  await expect(page.getByText('All day', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();

  const chip = card.getByRole('button', { name: 'Task set for Tomorrow', exact: true });
  await expect(chip).toHaveText('Tomorrow');
  await page.reload();
  await expect(chip).toHaveText('Tomorrow');

  // Open again, it still says "All day"; a time of day ends that.
  await card.hover();
  await chip.click();
  await expect(page.getByText('All day', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Time options' }).click();
  await page.getByRole('menuitem', { name: 'Evening' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByRole('button', { name: 'Task set for Tomorrow, 6:00 PM' })).toBeVisible();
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

test('on the board, the composer offers Archive while it holds something', async ({ page }) => {
  await page.getByLabel('Take a note…').click();
  const composer = page.locator('[data-no-marquee]').first();
  const archive = composer.getByRole('button', { name: 'Archive', exact: true });
  await expect(archive).toHaveCount(0);
  await composer.getByRole('button', { name: 'Remind me' }).click();
  await page.getByRole('menuitem', { name: 'Tomorrow' }).click();
  await expect(archive).toBeVisible();
  await composer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(composer.getByLabel('Title', { exact: true })).toHaveCount(0);

  // Words do it too, and the button goes with them (Keep, 2026-12-22).
  await page.getByLabel('Take a note…').click();
  await expect(archive).toHaveCount(0);
  const title = composer.getByLabel('Title', { exact: true });
  await title.fill('For later');
  await expect(archive).toBeVisible();
  await title.fill('');
  await expect(archive).toHaveCount(0);
  await composer.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByLabel('Take a note…').click();
  await expect(archive).toHaveCount(0);
});
