import { AxeBuilder } from '@axe-core/playwright';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { settleAnimations } from './axe.js';
import { enableExtras, signUpFreshUser } from './helpers.js';

/**
 * The Reminders calendar is an OpenKeep extra. The browser runs in
 * America/Fortaleza (the config's default, UTC−3 all year), so 10:00 on the
 * wall is 13:00Z and the cells below do not depend on the machine's zone.
 */
const TZ = 'America/Fortaleza';
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, '0');

/** Year and month (1-12) `offset` months from now, as the browser sees today. */
function monthFromNow(offset: number): { y: number; m: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const d = new Date(Date.UTC(y, m - 1 + offset, 1));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
}

const keyOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const monthName = ({ y, m }: { y: number; m: number }) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
const daysIn = ({ y, m }: { y: number; m: number }) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The cell of a day. */
const cell = (page: Page, key: string) => page.locator(`td[data-day="${key}"]`);

async function createNoteWithReminder(
  context: BrowserContext,
  title: string,
  reminder: { remindAt: string; rrule?: string },
): Promise<string> {
  const created = await context.request.post('/api/notes', { data: { title } });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()) as { id: string };
  const set = await context.request.put(`/api/notes/${id}/reminder`, {
    data: { timezone: TZ, ...reminder },
  });
  expect(set.ok(), `setting the reminder failed: ${set.status()}`).toBeTruthy();
  return id;
}

/** A weekly reminder anchored on the 2nd of next month and a one-time one on its 15th. */
async function seedMonth(context: BrowserContext) {
  const next = monthFromNow(1);
  const weeklyStart = Date.UTC(next.y, next.m - 1, 2, 12, 0); // 09:00 local
  await createNoteWithReminder(context, 'Weekly review', {
    remindAt: new Date(weeklyStart).toISOString(),
    rrule: 'FREQ=WEEKLY',
  });
  const dentistId = await createNoteWithReminder(context, 'Dentist', {
    remindAt: new Date(Date.UTC(next.y, next.m - 1, 15, 13, 0)).toISOString(), // 10:00 local
  });
  /** The weekly rule's days (1-31) in a month `offset` months from now. */
  const weeklyDays = (offset: number): number[] => {
    const { y, m } = monthFromNow(offset);
    const days: number[] = [];
    for (let d = 1; d <= daysIn({ y, m }); d++) {
      const diff = Math.round((Date.UTC(y, m - 1, d, 12, 0) - weeklyStart) / DAY_MS);
      if (diff >= 0 && diff % 7 === 0) days.push(d);
    }
    return days;
  };
  return { next, dentistId, weeklyDays };
}

// Each case signs up, seeds through the API and boots the dev server's modules.
test.describe.configure({ timeout: 60_000 });

test.describe('with the OpenKeep extras off', () => {
  test('the Reminders page stays Keep’s list, whatever view was chosen before', async ({
    context,
    page,
  }) => {
    await signUpFreshUser(context);
    await page.addInitScript(() => localStorage.setItem('openkeep.remindersView', 'calendar'));
    await page.goto('/reminders');
    await expect(page.getByText('Notes with upcoming reminders appear here')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Calendar', exact: true })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Reminders view' })).toHaveCount(0);
    await expect(page.getByRole('grid')).toHaveCount(0);
  });
});

test.describe('with the OpenKeep extras on', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ context }) => {
    await signUpFreshUser(context);
    await enableExtras(context);
  });

  test('switches to a month calendar that shows one-time and weekly reminders in their cells', async ({
    context,
    page,
  }) => {
    const { next, weeklyDays } = await seedMonth(context);
    await page.goto('/reminders');

    // The list is the default.
    await expect(page.getByRole('button', { name: 'Weekly review', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect(page.getByRole('grid')).toBeVisible();
    // The composer belongs to the list.
    await expect(page.getByLabel('Take a note…')).toHaveCount(0);

    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.getByRole('heading', { level: 2, name: monthName(next) })).toBeVisible();

    // Seven weekday headers, in the locale's order (Sunday first for en-US), each read out in full.
    await expect(page.getByRole('columnheader')).toHaveCount(7);
    await expect(page.getByRole('columnheader').first()).toContainText('Sunday');
    await expect(page.getByRole('columnheader').last()).toContainText('Saturday');

    const expected = weeklyDays(1);
    expect(expected.length).toBeGreaterThanOrEqual(4);
    for (let d = 1; d <= daysIn(next); d++) {
      const weekly = cell(page, keyOf(next.y, next.m, d)).getByRole('button', {
        name: /Weekly review/,
      });
      if (expected.includes(d)) {
        await expect(weekly).toBeVisible();
        await expect(weekly).toContainText('9:00 AM');
      } else {
        await expect(weekly).toHaveCount(0);
      }
    }
    const dentist = cell(page, keyOf(next.y, next.m, 15)).getByRole('button', { name: /Dentist/ });
    await expect(dentist).toBeVisible();
    await expect(dentist).toContainText('10:00 AM');
    await expect(
      cell(page, keyOf(next.y, next.m, 14)).getByRole('button', { name: /Dentist/ }),
    ).toHaveCount(0);
    // The cell announces its date and how many reminders it holds.
    const dentistDay = new Intl.DateTimeFormat('en-US', {
      dateStyle: 'full',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(next.y, next.m - 1, 15)));
    await expect(cell(page, keyOf(next.y, next.m, 15))).toHaveAttribute(
      'aria-label',
      new RegExp(`^${dentistDay}, \\d reminders?$`),
    );

    // The rule keeps going into the month after, on the same weekday.
    await page.getByRole('button', { name: 'Next month' }).click();
    const after = monthFromNow(2);
    await expect(page.getByRole('heading', { level: 2, name: monthName(after) })).toBeVisible();
    const afterDays = weeklyDays(2);
    expect(afterDays.length).toBeGreaterThanOrEqual(4);
    for (const d of afterDays) {
      await expect(
        cell(page, keyOf(after.y, after.m, d)).getByRole('button', { name: /Weekly review/ }),
      ).toBeVisible();
    }
    await expect(page.getByRole('button', { name: /Dentist/ })).toHaveCount(0);

    // Back to today's month: today is marked, and the dots of next month are gone.
    await page.getByRole('button', { name: 'Today' }).click();
    const now = monthFromNow(0);
    await expect(page.getByRole('heading', { level: 2, name: monthName(now) })).toBeVisible();
    await expect(page.locator('td[aria-current="date"]')).toHaveCount(1);
  });

  test('remembers the chosen view in this browser', async ({ page }) => {
    await page.goto('/reminders');
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect(page.getByRole('grid')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('grid')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Calendar', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await expect(page.getByRole('grid')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Notes with upcoming reminders appear here')).toBeVisible();
  });

  test('opens the note from a calendar entry, and the calendar is still there after', async ({
    context,
    page,
  }) => {
    const { next, dentistId } = await seedMonth(context);
    await page.goto('/reminders');
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await page.getByRole('button', { name: 'Next month' }).click();

    await cell(page, keyOf(next.y, next.m, 15))
      .getByRole('button', { name: /Dentist/ })
      .click();
    await expect(page).toHaveURL(new RegExp(`#NOTE/${dentistId}$`));
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Title', { exact: true })).toHaveValue('Dentist');

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page).not.toHaveURL(/#NOTE/);
    await expect(page.getByRole('heading', { level: 2, name: monthName(next) })).toBeVisible();
    await expect(
      cell(page, keyOf(next.y, next.m, 15)).getByRole('button', { name: /Dentist/ }),
    ).toBeVisible();
  });

  test('moves with the keyboard: one tab stop, arrows, Home/End, PageUp/PageDown, Enter to open', async ({
    context,
    page,
  }) => {
    const { next, dentistId } = await seedMonth(context);
    await page.goto('/reminders');
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.getByRole('heading', { level: 2, name: monthName(next) })).toBeVisible();

    // A single day is in the tab order, however many days the month has.
    await expect(page.locator('td[tabindex="0"]')).toHaveCount(1);

    const key = (d: number) => keyOf(next.y, next.m, d);
    await cell(page, key(15)).focus();
    await expect(cell(page, key(15))).toBeFocused();
    await expect(page.locator('td[tabindex="0"]')).toHaveCount(1);

    await page.keyboard.press('ArrowRight');
    await expect(cell(page, key(16))).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowDown');
    await expect(cell(page, key(22))).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(cell(page, key(15))).toBeFocused();

    // Home / End: the first and last day of the week (Sunday first for en-US).
    const weekday = new Date(Date.UTC(next.y, next.m - 1, 15)).getUTCDay();
    await page.keyboard.press('Home');
    await expect(cell(page, key(15 - weekday))).toBeFocused();
    await page.keyboard.press('End');
    await expect(cell(page, key(15 - weekday + 6))).toBeFocused();

    // Leaving the month turns the page.
    await cell(page, key(1)).focus();
    await page.keyboard.press('ArrowLeft');
    const previous = monthFromNow(0);
    await expect(page.getByRole('heading', { level: 2, name: monthName(previous) })).toBeVisible();
    await expect(cell(page, keyOf(previous.y, previous.m, daysIn(previous)))).toBeFocused();
    await page.keyboard.press('PageDown');
    await expect(page.getByRole('heading', { level: 2, name: monthName(next) })).toBeVisible();
    await page.keyboard.press('PageUp');
    await expect(page.getByRole('heading', { level: 2, name: monthName(previous) })).toBeVisible();
    await page.keyboard.press('PageDown');

    // Enter steps into the day's entries, Escape steps back out, Enter on an entry opens the note.
    await cell(page, key(15)).focus();
    await page.keyboard.press('Enter');
    const dentist = cell(page, key(15)).getByRole('button', { name: /Dentist/ });
    await expect(dentist).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(cell(page, key(15))).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`#NOTE/${dentistId}$`));
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('"+N more" reveals the rest of a crowded day', async ({ context, page }) => {
    const next = monthFromNow(1);
    await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        createNoteWithReminder(context, `Crowd ${i}`, {
          remindAt: new Date(Date.UTC(next.y, next.m - 1, 20, 12 + i, 0)).toISOString(),
        }),
      ),
    );
    await page.goto('/reminders');
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await page.getByRole('button', { name: 'Next month' }).click();

    const day = cell(page, keyOf(next.y, next.m, 20));
    await expect(day.getByRole('button', { name: /Crowd/ })).toHaveCount(3);
    // Earliest first: 09:00, 10:00, 11:00 local.
    await expect(day.getByRole('button', { name: /Crowd/ }).first()).toContainText('10:00 AM');
    const more = day.getByRole('button', { name: /Show 2 more reminders/ });
    await expect(more).toHaveText('+2 more');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await more.click();
    await expect(day.getByRole('button', { name: /Crowd/ })).toHaveCount(5);
    const less = day.getByRole('button', { name: /Show fewer reminders/ });
    await expect(less).toHaveAttribute('aria-expanded', 'true');
    await less.click();
    await expect(day.getByRole('button', { name: /Crowd/ })).toHaveCount(3);
  });

  test('a snoozed reminder sits at its snoozed time, and a deleted one leaves the calendar', async ({
    context,
    page,
  }) => {
    const next = monthFromNow(1);
    const id = await createNoteWithReminder(context, 'Moved', {
      remindAt: new Date(Date.UTC(next.y, next.m - 1, 10, 13, 0)).toISOString(),
    });
    const snooze = await context.request.post(`/api/notes/${id}/reminder/snooze`, {
      data: { until: new Date(Date.UTC(next.y, next.m - 1, 12, 17, 30)).toISOString() },
    });
    expect(snooze.ok()).toBeTruthy();

    await page.goto('/reminders');
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(
      cell(page, keyOf(next.y, next.m, 10)).getByRole('button', { name: /Moved/ }),
    ).toHaveCount(0);
    const moved = cell(page, keyOf(next.y, next.m, 12)).getByRole('button', { name: /Moved/ });
    await expect(moved).toContainText('2:30 PM');
    await expect(moved).toContainText('snoozed'); // read out by screen readers

    // Deleting the reminder in the editor clears it from the calendar.
    await moved.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /^Delete task for / }).click();
    await page
      .getByRole('alertdialog', { name: 'Delete task?' })
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await expect(dialog.getByRole('button', { name: /^Delete task for / })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Moved/ })).toHaveCount(0);
  });

  test('has no serious accessibility violations in light and dark', async ({ context, page }) => {
    test.setTimeout(60_000);
    await seedMonth(context);
    await page.goto('/reminders');
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    for (const theme of ['light', 'dark'] as const) {
      if (theme === 'dark') {
        await page.getByRole('button', { name: 'Settings' }).click();
        await page.getByRole('menuitem', { name: 'Enable dark theme' }).click();
      }
      await expect(page.getByRole('button', { name: /Weekly review/ }).first()).toBeVisible();
      await settleAnimations(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa'])
        .include('main')
        .analyze();
      const serious = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        serious,
        `${theme}: ${serious.map((v) => `${v.id} (${v.nodes.map((n) => n.target.join(' ')).join(' | ')})`).join(', ')}`,
      ).toEqual([]);
    }
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('lists the selected day under the grid and opens the note from it', async ({
    context,
    page,
  }) => {
    await signUpFreshUser(context);
    await enableExtras(context);
    const { next, dentistId } = await seedMonth(context);
    await page.goto('/reminders');
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.getByRole('heading', { level: 2, name: monthName(next) })).toBeVisible();

    // No entry text inside the narrow cells, and the page does not scroll sideways.
    await expect(cell(page, keyOf(next.y, next.m, 15)).getByRole('button')).toHaveCount(0);
    const overflow = await page.evaluate<number>(
      'document.documentElement.scrollWidth - window.innerWidth',
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // Tapping a day lists its reminders under the grid.
    await cell(page, keyOf(next.y, next.m, 15)).click();
    const dayTitle = new Intl.DateTimeFormat('en-US', {
      dateStyle: 'full',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(next.y, next.m - 1, 15)));
    const agenda = page.getByRole('region', { name: dayTitle });
    await expect(agenda.getByRole('button', { name: /Dentist/ })).toBeVisible();
    // The 17th has nothing (the weekly rule falls on the 2nd, 9th, 16th, 23rd, 30th).
    await cell(page, keyOf(next.y, next.m, 17)).click();
    await expect(page.getByText('No reminders on this day')).toBeVisible();

    await cell(page, keyOf(next.y, next.m, 15)).click();
    await agenda.getByRole('button', { name: /Dentist/ }).click();
    await expect(page).toHaveURL(new RegExp(`#NOTE/${dentistId}$`));
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});
