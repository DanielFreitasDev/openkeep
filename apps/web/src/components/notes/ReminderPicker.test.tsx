// @vitest-environment happy-dom
import type { SetReminder } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { settingsQuery } from '../../lib/queries.js';
import type { ReminderDraft } from '../../lib/reminder-state.js';
import { ReminderPicker } from './ReminderPicker.js';

vi.mock('../../hooks/use-push.js', () => ({ requestPushPermission: vi.fn() }));
vi.mock('../../hooks/use-google.js', () => ({
  useGoogleIntegration: () => ({ integration: null }),
}));

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const local = (day: number, hour: number, minute = 0, month = 11) =>
  new Date(2026, month, day, hour, minute).toISOString();

const onApply = vi.fn<(body: SetReminder) => void>();
const onDone = vi.fn();

async function open(
  reminder: Partial<ReminderDraft> | null = null,
  { onDelete, lang = 'en' }: { onDelete?: () => void; lang?: string } = {},
) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  qc.setQueryData(settingsQuery.queryKey, {
    reminderMorning: '08:00',
    reminderAfternoon: '13:00',
    reminderEvening: '18:00',
  } as never);
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: lang,
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
  render(
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>
        <ReminderPicker
          reminder={reminder && { remindAt: local(28, 10), timezone, ...reminder }}
          onApply={onApply}
          onDone={onDone}
          onDelete={onDelete}
        />
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

/** Keep's narrow no-break space before AM/PM reads as a plain one here. */
const plain = (text: string | null | undefined) => (text ?? '').replace(/\u202f/g, ' ').trim();
const button = (name: string) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const shown = (name: string) => plain(field(name).value);
const wrong = (name: string) => field(name).getAttribute('aria-invalid') === 'true';
const rows = (name: string) =>
  within(screen.getByRole('menu', { name }))
    .getAllByRole('menuitem')
    .map((r) => plain(r.textContent));
const pick = (name: RegExp | string) => {
  const row = screen.getByRole('menuitem', { name });
  fireEvent.mouseDown(row);
  fireEvent.click(row);
};
const typeIn = (name: string, text: string) => {
  act(() => field(name).focus());
  fireEvent.change(field(name), { target: { value: text } });
};
const leave = (name: string) => act(() => field(name).blur());
const saves = () => button('Save').getAttribute('aria-disabled') !== 'true';
const saved = () => onApply.mock.calls[0]?.[0];

beforeEach(() => {
  // Wednesday, ten past nine in the morning.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23, 9, 10) });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('the menu', () => {
  it('starts a note without a reminder, with three moments and the way to any other', async () => {
    await open();
    const menu = screen.getByRole('menu', { name: 'Remind me later' });
    expect(document.activeElement).toBe(menu);
    expect(rows('Remind me later')).toEqual([
      'Later today6:00 PM',
      'Tomorrow8:00 AM',
      'Next weekMon, 8:00 AM',
      'Pick date & time',
    ]);

    pick(/^Tomorrow/);
    expect(saved()).toEqual({ remindAt: local(24, 8), allDay: false, rrule: null, timezone });
    expect(onDone).toHaveBeenCalled();
  });

  it('is walked with the arrows, and Enter takes the row they are on', async () => {
    await open();
    const menu = screen.getByRole('menu', { name: 'Remind me later' });
    const lit = () =>
      plain(document.getElementById(menu.getAttribute('aria-activedescendant') ?? '')?.textContent);
    expect(lit()).toBe('');
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(lit()).toBe('Pick date & time');
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(lit()).toMatch(/^Later today/);
    fireEvent.keyDown(menu, { key: 'Enter' });
    expect(saved()?.remindAt).toBe(local(23, 18));
  });

  it('has "Delete reminder" only where it is offered', async () => {
    const onDelete = vi.fn();
    await open({}, { onDelete });
    fireEvent.click(button('Go back'));
    expect(rows('Remind me later')).toContain('Delete reminder');
    pick('Delete reminder');
    expect(onDelete).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
    cleanup();

    await open({});
    fireEvent.click(button('Go back'));
    expect(rows('Remind me later')).not.toContain('Delete reminder');
  });
});

describe('date and time', () => {
  it('comes first for a note with a reminder, filled with it', async () => {
    await open({ rrule: 'FREQ=WEEKLY' });
    expect(document.activeElement).toBe(button('Go back'));
    expect(shown('Add a date')).toBe('Dec 28, 2026');
    expect(shown('Add a time')).toBe('10:00 AM');
    expect(screen.getByText('Repeats weekly on Monday')).toBeTruthy();

    fireEvent.click(button('Save'));
    expect(saved()).toMatchObject({ remindAt: local(28, 10), allDay: false, timezone });
    expect(saved()?.rrule).toMatch(/^FREQ=WEEKLY/);
  });

  it('takes what is typed, underlines what is no time, and then saves nothing', async () => {
    await open({});
    typeIn('Add a time', '25:00');
    // Nothing is said while it is being typed.
    expect(wrong('Add a time')).toBe(false);
    leave('Add a time');
    expect(shown('Add a time')).toBe('25:00');
    expect(wrong('Add a time')).toBe(true);
    expect(saves()).toBe(false);
    fireEvent.click(button('Save'));
    expect(onApply).not.toHaveBeenCalled();

    typeIn('Add a time', '9:30 pm');
    fireEvent.keyDown(field('Add a time'), { key: 'Enter' });
    expect(shown('Add a time')).toBe('9:30 PM');
    expect(saves()).toBe(true);

    // What is no date is today, and by then half past nine is still to come.
    typeIn('Add a date', 'whenever');
    leave('Add a date');
    expect(shown('Add a date')).toBe('Dec 23, 2026');
    fireEvent.click(button('Save'));
    expect(saved()?.remindAt).toBe(local(23, 21, 30));
  });

  it('refuses a time gone by', async () => {
    await open({ remindAt: local(23, 8) });
    expect(wrong('Add a time')).toBe(true);
    expect(saves()).toBe(false);
  });

  it('offers the times of day still to come, the whole day and a time to type', async () => {
    await open({ remindAt: local(23, 12) });
    fireEvent.click(button('Time options'));
    const list = screen.getByRole('menu', { name: 'Time options' });
    expect(document.activeElement).toBe(list);
    expect(rows('Time options')).toEqual([
      'Morning8:00 AM',
      'Afternoon1:00 PM',
      'Evening6:00 PM',
      'Night8:00 PM',
      'All day',
      'Custom',
    ]);
    // The morning is over.
    const morning = within(list).getByRole('menuitem', { name: /^Morning/ });
    expect(morning.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(morning);
    expect(shown('Add a time')).toBe('12:00 PM');

    pick('All day');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(shown('Add a time')).toBe('All day');
    expect(field('Add a time').readOnly).toBe(true);
    fireEvent.click(button('Save'));
    expect(saved()).toMatchObject({ remindAt: local(23, 9), allDay: true });

    fireEvent.click(button('Time options'));
    pick('Custom');
    expect(shown('Add a time')).toBe('');
    expect(field('Add a time').readOnly).toBe(false);
    expect(document.activeElement).toBe(field('Add a time'));
  });

  it('closes a list as the focus leaves its field', async () => {
    await open({});
    act(() => field('Add a time').focus());
    fireEvent.mouseDown(field('Add a time'));
    expect(screen.getByRole('menu', { name: 'Time options' })).toBeTruthy();
    // The pointer leaves the focus where the typing goes.
    expect(document.activeElement).toBe(field('Add a time'));
    act(() => field('Add a date').focus());
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('the calendar', () => {
  const cell = (name: string) => screen.getByRole('gridcell', { name });

  it('shows the month of the date, and picks no day gone by', async () => {
    await open({});
    fireEvent.click(button('Date options'), { detail: 1 });
    expect(screen.getByRole('grid', { name: 'December 2026' })).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)[0]).toBe('Sun');
    expect(cell('28 Dec').getAttribute('aria-selected')).toBe('true');
    expect(cell('23 Dec').getAttribute('aria-current')).toBe('date');
    expect(cell('22 Dec').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(cell('22 Dec'));
    expect(shown('Add a date')).toBe('Dec 28, 2026');

    fireEvent.click(button('Next month'));
    fireEvent.click(cell('6 Jan'));
    expect(shown('Add a date')).toBe('Jan 6, 2027');
    expect(screen.queryByRole('grid')).toBeNull();
    expect(document.activeElement).toBe(field('Add a date'));
  });

  it('is walked with the keys', async () => {
    await open({});
    fireEvent.click(button('Date options'), { detail: 0 });
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    const at = () => document.activeElement?.getAttribute('aria-label');
    expect(at()).toBe('28 Dec');
    press('ArrowRight');
    expect(at()).toBe('29 Dec');
    press('ArrowUp');
    expect(at()).toBe('22 Dec');
    // A day gone by can be walked over, not picked.
    press('Enter');
    expect(screen.getByRole('grid')).toBeTruthy();
    press('End');
    expect(at()).toBe('26 Dec');
    press('PageDown');
    expect(at()).toBe('26 Jan');
    press('Enter');
    expect(shown('Add a date')).toBe('Jan 26, 2027');
  });

  it('begins its weeks as the language does', async () => {
    await open({}, { lang: 'es' });
    fireEvent.click(button('Opciones de fecha'), { detail: 1 });
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)[0]).toBe('lun');
  });
});

describe('repeating', () => {
  const custom = async (reminder: Partial<ReminderDraft> = {}) => {
    await open(reminder);
    fireEvent.click(button('Repeat options'));
    pick('Custom');
  };
  const sentence = () => document.querySelector('[data-reminder-box] [aria-live]')?.textContent;

  it('takes the plain ones from its list', async () => {
    await open({});
    fireEvent.click(button('Repeat options'));
    expect(rows('Repeat options')).toEqual([
      'Does not repeat',
      'Daily',
      'Weekly',
      'Monthly',
      'Yearly',
      'Custom',
    ]);
    pick('Yearly');
    expect(document.activeElement).toBe(button('Repeat options'));
    expect(screen.getByText('Yearly')).toBeTruthy();
    fireEvent.click(button('Save'));
    expect(saved()?.rrule).toBe('FREQ=YEARLY');
  });

  it('sets up a custom one, and says it in a sentence', async () => {
    await custom();
    expect(document.activeElement).toBe(button('Go back'));
    expect(sentence()).toBe('Repeats daily');

    fireEvent.click(button('Repeat options'));
    pick('Week');
    // The reminder's own weekday is picked: the 28th is a Monday.
    expect(button('Mon').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('Thu'));
    expect(sentence()).toBe('Repeats weekly on Monday and Thursday');

    typeIn('Repeat interval', '2');
    expect(sentence()).toBe('Repeats every 2 weeks on Monday and Thursday');
    // What is no number changes nothing, and goes with the focus.
    typeIn('Repeat interval', '0');
    expect(sentence()).toBe('Repeats every 2 weeks on Monday and Thursday');
    leave('Repeat interval');
    expect(shown('Repeat interval')).toBe('2');

    typeIn('occurrences', '5');
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /^After/ }).checked).toBe(true);
    expect(sentence()).toBe('Repeats every 2 weeks on Monday and Thursday. Occurs 5 times');

    fireEvent.click(button('Done'));
    expect(screen.getByText(/^Repeats every 2 weeks on Monday and Thursday/)).toBeTruthy();
    fireEvent.click(button('Save'));
    expect(saved()?.rrule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;COUNT=5');
  });

  it('knows which weekday of the month the date is, and its last day', async () => {
    await custom({ remindAt: local(31, 10) });
    fireEvent.click(button('Repeat options'));
    pick('Month');
    const choices = within(screen.getByRole('radiogroup', { name: 'Month' })).getAllByRole('radio');
    expect(choices.map((c) => c.closest('div')?.textContent)).toEqual([
      'On the same day each month',
      'On the last Thursday of the month',
      'On the last day of the month',
    ]);
    fireEvent.click(choices[2]!);
    expect(sentence()).toBe('Repeats monthly on the last day of the month');
  });

  it('ends on a day of the calendar', async () => {
    await custom();
    fireEvent.click(button('End date options'), { detail: 1 });
    expect(screen.getByRole('grid', { name: 'December 2027' })).toBeTruthy();
    fireEvent.click(screen.getByRole('gridcell', { name: '10 Dec' }));
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /^On/ }).checked).toBe(true);
    expect(sentence()).toBe('Repeats daily. Occurs until Dec 10, 2027');
  });
});
