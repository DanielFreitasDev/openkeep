import { type BrowserContext, expect, type Locator, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  openNoteCard,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';

/** Where the browser is (playwright.config.ts), which the machine running the tests may not be. */
const TIMEZONE = 'America/Fortaleza';
const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
/** Longer ago than the notice of one that has just gone by, which would be in the way. */
const anHourAgo = () => new Date(Date.now() - 3_600_000);
/** "Dec 28, 2026": a day as the date field writes it. */
const written = (day: Date) =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: TIMEZONE }).format(day);
/** "28 Dec": a day as the calendar's cells are named. */
const cellName = (day: Date) => {
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-US', { ...options, timeZone: TIMEZONE }).format(day);
  return `${part({ day: 'numeric' })} ${part({ month: 'short' })}`;
};

async function noteWithReminder(
  context: BrowserContext,
  title: string,
  reminder: { remindAt: Date; rrule?: string; allDay?: boolean },
) {
  const res = await context.request.post('/api/notes', {
    data: { type: 'text', title, bodyHtml: '<p>words</p>' },
  });
  const { id } = (await res.json()) as { id: string };
  const put = await context.request.put(`/api/notes/${id}/reminder`, {
    data: { timezone: TIMEZONE, ...reminder },
  });
  expect(put.ok(), `setting the reminder failed: ${put.status()}`).toBeTruthy();
  return id;
}

async function serverReminder(context: BrowserContext, id: string) {
  const note = (await (await context.request.get(`/api/notes/${id}`)).json()) as {
    reminder: { remindAt: string; rrule: string | null; completedAt: string | null } | null;
  };
  return note.reminder;
}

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

  // Its × asks first.
  await cardRootByTitle(page, 'Call mom').hover();
  await page.getByRole('button', { name: 'Delete task for Call mom' }).click();
  await page
    .getByRole('alertdialog', { name: 'Delete task?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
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
  await expect(page.getByRole('textbox', { name: 'Add a date' })).toHaveValue(written(inDays(1)));
  await expect(page.getByRole('textbox', { name: 'Add a time' })).toHaveValue(/^8:00.AM$/);
  await expect(page.getByText('Does not repeat')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Go back' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(chip).toBeFocused();

  // So does the bell, once there is a reminder.
  const bell = card.getByRole('button', { name: 'Remind me' });
  await card.hover();
  await bell.click();
  await expect(page.getByText('Pick date & time', { exact: true })).toBeVisible();
  await expect(page.getByTestId('tooltip')).toHaveText('Go back');
  await page.keyboard.press('Escape');
  await expect(bell).toBeFocused();

  // The × is named after the note, and asks before it deletes the reminder.
  await card.hover();
  await card.getByRole('button', { name: 'Delete task for Call mom' }).click();
  const question = page.getByRole('alertdialog', { name: 'Delete task?' });
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toHaveCount(0);
  await expect(chip).toBeVisible();
  await card.hover();
  await card.getByRole('button', { name: 'Delete task for Call mom' }).click();
  await question.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(question).toHaveCount(0);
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
  const day = page.getByRole('gridcell', { name: cellName(inDays(2)), exact: true });
  await page.getByRole('button', { name: 'Date options' }).click();
  await expect(page.getByRole('grid')).toBeVisible();
  if ((await day.count()) === 0) await page.getByRole('button', { name: 'Next month' }).click();
  await day.click();
  await expect(page.getByRole('textbox', { name: 'Add a date' })).toHaveValue(written(inDays(2)));
  await page.getByRole('button', { name: 'Time options' }).click();
  await page.getByRole('menuitem', { name: 'Custom' }).click();
  await page.keyboard.type('09:30');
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
  const time = page.getByRole('textbox', { name: 'Add a time' });
  await expect(time).toHaveValue('All day');
  await page.getByRole('textbox', { name: 'Add a date' }).fill(written(inDays(1)));
  await page.getByRole('button', { name: 'Save' }).click();

  const chip = card.getByRole('button', { name: 'Task set for Tomorrow', exact: true });
  await expect(chip).toHaveText('Tomorrow');
  await page.reload();
  await expect(chip).toHaveText('Tomorrow');

  // Open again, it still says "All day"; a time of day ends that.
  await card.hover();
  await chip.click();
  await expect(time).toHaveValue('All day');
  await page.getByRole('button', { name: 'Time options' }).click();
  await page.getByRole('menuitem', { name: 'Evening' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByRole('button', { name: 'Task set for Tomorrow, 6:00 PM' })).toBeVisible();
});

test('REM-05: a date and a time can be typed, and what is none is not saved', async ({ page }) => {
  await composeNote(page, { title: 'Dentist', body: 'bring the card' });
  const card = cardRootByTitle(page, 'Dentist');
  await card.hover();
  await card.getByRole('button', { name: 'Remind me' }).click();
  await page.getByRole('menuitem', { name: 'Pick date & time' }).click();
  const date = page.getByRole('textbox', { name: 'Add a date' });
  const time = page.getByRole('textbox', { name: 'Add a time' });
  const save = page.getByRole('button', { name: 'Save' });
  const list = page.getByRole('menu', { name: 'Time options' });

  // The pointer opens the list and leaves the focus in the field, to type in.
  await time.click();
  await expect(list).toBeVisible();
  await expect(time).toBeFocused();
  await time.fill('25:00');
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(0);
  await expect(time).toHaveValue('25:00');
  await expect(time).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await save.click({ force: true });
  await expect(page.getByText('Pick date & time', { exact: true })).toBeVisible();

  await time.fill('9:30 pm');
  await date.fill(written(inDays(3)));
  await expect(time).toHaveValue(/^9:30.PM$/);
  await page.keyboard.press('Tab');
  await expect(time).not.toHaveAttribute('aria-invalid', 'true');

  // A day gone by is refused through the time it gives, and anything else is today.
  await date.fill(written(inDays(-3)));
  await page.keyboard.press('Tab');
  await expect(time).toHaveAttribute('aria-invalid', 'true');
  await date.fill('someday');
  await page.keyboard.press('Tab');
  await expect(date).toHaveValue(written(new Date()));
  // Late in the evening half past nine of today is gone by: the new day is taken in first.
  await date.fill(written(inDays(3)));
  await page.keyboard.press('Tab');
  await save.click();
  await expect(card.getByRole('button', { name: /^Task set for .*, 9:30.PM$/ })).toBeVisible();
});

test('REM-06: a repeat of its own, said in a sentence and found again as it was set', async ({
  context,
  page,
}) => {
  // The first Monday two days away or more.
  const weekday = (day: Date) =>
    new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: TIMEZONE }).format(day);
  const monday = [2, 3, 4, 5, 6, 7, 8].map(inDays).find((day) => weekday(day) === 'Mon')!;
  const id = await noteWithReminder(context, 'Water plants', { remindAt: monday });
  await page.reload();
  const card = cardRootByTitle(page, 'Water plants');
  await card.hover();
  await card.getByRole('button', { name: 'Remind me' }).click();

  const box = page.locator('[data-reminder-box]');
  const choose = async (option: string) => {
    await box.getByRole('button', { name: 'Repeat options' }).click();
    await box.getByRole('menuitem', { name: option, exact: true }).click();
  };
  await choose('Custom');
  await expect(box.getByRole('button', { name: 'Go back' })).toBeFocused();
  await expect(box.getByText('Repeats daily')).toBeVisible();
  await choose('Week');
  await expect(box.getByRole('button', { name: 'Mon' })).toHaveAttribute('aria-pressed', 'true');
  await box.getByRole('button', { name: 'Thu' }).click();
  await box.getByRole('textbox', { name: 'Repeat interval' }).fill('2');
  await box.getByRole('textbox', { name: 'occurrences' }).fill('5');
  const sentence = 'Repeats every 2 weeks on Monday and Thursday. Occurs 5 times';
  await expect(box.getByText(sentence, { exact: true })).toBeVisible();
  await box.getByRole('button', { name: 'Done' }).click();

  await expect(box.getByText(sentence, { exact: true })).toBeVisible();
  await box.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByRole('button', { name: /^Recurring task set for / })).toBeVisible();
  await expect
    .poll(async () => (await serverReminder(context, id))?.rrule)
    .toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;COUNT=5');

  await page.reload();
  await card.hover();
  await card.getByRole('button', { name: 'Remind me' }).click();
  await expect(box.getByText(sentence, { exact: true })).toBeVisible();
  await choose('Custom');
  await expect(box.getByRole('textbox', { name: 'Repeat interval' })).toHaveValue('2');
  await expect(box.getByRole('button', { name: 'Thu' })).toHaveAttribute('aria-pressed', 'true');
  await expect(box.getByRole('radio', { name: /^After/ })).toBeChecked();
});

test('REM-07: an open note says when its reminder was sent, and the tick completes it', async ({
  context,
  page,
}) => {
  const id = await noteWithReminder(context, 'Pay rent', { remindAt: anHourAgo() });
  await page.reload();
  const band = page.locator('[data-sent-band]');

  // Gone by, and not complete: dimmed, its words whole.
  const chip = cardRootByTitle(page, 'Pay rent').locator('[data-reminder-chip]');
  await expect(chip).toHaveCSS('opacity', '0.54');
  await expect(chip).toHaveCSS('text-decoration-line', 'none');
  await openNoteCard(page, 'Pay rent');
  await expect(band).toHaveText(/^Sent (Today|Yesterday), /);
  await band.getByRole('button', { name: 'Mark task as complete.' }).click();
  await expect(band).toHaveCount(0);
  await expect(
    page.getByRole('dialog').getByRole('button', { name: /^Completed task set for / }),
  ).toBeVisible();
  await expect
    .poll(async () => (await serverReminder(context, id))?.completedAt)
    .toEqual(expect.any(String));
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(chip).toHaveCSS('text-decoration-line', 'line-through');
});

test('REM-07: completing a reminder that repeats takes it to its next time', async ({
  context,
  page,
}) => {
  const id = await noteWithReminder(context, 'Take pills', {
    remindAt: anHourAgo(),
    rrule: 'FREQ=DAILY',
  });
  await page.reload();
  await openNoteCard(page, 'Take pills');
  const band = page.locator('[data-sent-band]');
  await band.getByRole('button', { name: 'Mark task as complete.' }).click();
  await expect(band).toHaveCount(0);
  const next = page.getByRole('dialog').locator('[data-reminder-chip]');
  await expect(next).toHaveText(/^(Today|Tomorrow), /);
  await expect(next).toHaveCSS('opacity', '1');
  await expect
    .poll(async () => Date.parse((await serverReminder(context, id))?.remindAt ?? ''))
    .toBeGreaterThan(Date.now());
  await page.keyboard.press('Escape');

  // Nothing is left to say when it is opened again.
  await openNoteCard(page, 'Take pills');
  await settledEditor(page);
  await expect(band).toHaveCount(0);
});

test('REM-08: the Reminders page goes by time, and leaves out what is complete', async ({
  context,
  page,
}) => {
  await noteWithReminder(context, 'Next week', { remindAt: inDays(7) });
  await noteWithReminder(context, 'Last week', { remindAt: inDays(-7) });
  await noteWithReminder(context, 'In two days', { remindAt: inDays(2) });
  await page.goto('/#reminders');
  await page.reload();
  const titles = page.locator('[data-note-id] [data-card-open]');
  const order = () => titles.evaluateAll((cards) => cards.map((c) => c.getAttribute('aria-label')));
  await expect.poll(order).toEqual(['Last week', 'In two days', 'Next week']);

  await openNoteCard(page, 'Last week');
  await page.getByRole('button', { name: 'Mark task as complete.' }).click();
  await expect(page.locator('[data-sent-band]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(order).toEqual(['In two days', 'Next week']);
  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  await expect(cardByTitle(page, 'Last week')).toBeVisible();
});

test('REM-09: on the Reminders page a reminder gone by has a tick where the bell was', async ({
  context,
  page,
}) => {
  await noteWithReminder(context, 'Last week', { remindAt: inDays(-7) });
  await noteWithReminder(context, 'In two days', { remindAt: inDays(2) });
  const tool = async (title: string, name: string) => {
    await cardRootByTitle(page, title).hover();
    return cardRootByTitle(page, title).getByRole('button', { name, exact: true });
  };
  await page.reload();
  // Elsewhere it is the bell, whatever the reminder.
  await expect(await tool('Last week', 'Remind me')).toBeVisible();

  await page.goto('/#reminders');
  await expect(await tool('In two days', 'Remind me')).toBeVisible();
  const done = await tool('Last week', 'Mark as done');
  await expect(done).toBeVisible();
  await expect(await tool('Last week', 'Remind me')).toHaveCount(0);
  await done.click();
  await expect(cardByTitle(page, 'Last week')).toHaveCount(0);
  await expect(cardByTitle(page, 'In two days')).toBeVisible();

  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  await expect(
    cardRootByTitle(page, 'Last week').getByRole('button', { name: /^Completed task set for / }),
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
