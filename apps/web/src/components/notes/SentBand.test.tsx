// @vitest-environment happy-dom
import type { FullNote, Reminder } from '@openkeep/shared';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { notesQuery } from '../../lib/notes-api.js';
import { settingsQuery } from '../../lib/queries.js';
import { NoteReminderChip } from './ReminderChip.js';
import { SentBand } from './SentBand.js';

const { completeReminderApi, net } = vi.hoisted(() => ({
  completeReminderApi: vi.fn(),
  net: { online: true },
}));
vi.mock('../../lib/reminders-api.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  completeReminderApi,
}));
vi.mock('../../hooks/use-online.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useOfflineLocked: () => !net.online,
}));

const inMinutes = (n: number) => new Date(Date.now() + n * 60_000).toISOString();
const reminder = (more: Partial<Reminder> = {}): Reminder => ({
  remindAt: inMinutes(-5),
  allDay: false,
  rrule: null,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  snoozedUntil: null,
  rangAt: null,
  done: false,
  completedAt: null,
  ...more,
});

function Opened() {
  const { data } = useQuery({ ...notesQuery, enabled: false });
  const note = data?.[0];
  return note ? (
    <>
      <SentBand note={note} />
      <NoteReminderChip note={note} />
    </>
  ) : null;
}

async function show(more: Partial<Reminder> = {}, note: Partial<FullNote> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  qc.setQueryData(settingsQuery.queryKey, { openkeepExtras: false } as never);
  qc.setQueryData(notesQuery.queryKey, [
    {
      id: 'n1',
      title: 'Bills',
      bodyHtml: '',
      items: [],
      attachments: [],
      trashedAt: null,
      reminder: reminder(more),
      ...note,
    } as unknown as FullNote,
  ]);
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
  render(
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>
        <Opened />
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

const band = () => document.querySelector('[data-sent-band]');
const chip = () => document.querySelector('[data-reminder-chip]');
const tick = () => screen.getByRole('button', { name: 'Mark task as complete.' });

beforeEach(() => {
  net.online = true;
  completeReminderApi.mockReset();
});
afterEach(cleanup);

it('says when a reminder that has gone by was sent, until it is marked as complete', async () => {
  completeReminderApi.mockResolvedValue(reminder({ done: true, completedAt: inMinutes(0) }));
  await show();
  expect(band()?.textContent).toMatch(/^Sent (Today|Yesterday), /);
  // Gone by is not complete: the chip is dimmed, not struck through.
  expect(chip()?.className).toContain('opacity-54');
  expect(chip()?.className).not.toContain('line-through');

  fireEvent.click(tick());
  await waitFor(() => expect(band()).toBeNull());
  expect(completeReminderApi).toHaveBeenCalledWith('n1');
  expect(chip()?.className).toContain('line-through');
  expect(screen.getByRole('button', { name: /^Completed task set for / })).toBeTruthy();
});

it('goes on with a repeating one to its next time', async () => {
  const next = reminder({ rrule: 'FREQ=DAILY', remindAt: inMinutes(24 * 60 - 5) });
  completeReminderApi.mockResolvedValue(next);
  await show({ ...next, rangAt: inMinutes(-5) });
  // What rang is what is shown, not the time to come.
  expect(
    screen.getByRole('button', { name: /^Recurring task set for (Today|Yesterday)/ }),
  ).toBeTruthy();
  fireEvent.click(tick());
  await waitFor(() => expect(band()).toBeNull());
  expect(chip()?.className).not.toContain('opacity-54 ');
  expect(
    screen.getByRole('button', { name: /^Recurring task set for (Tomorrow|Today)/ }),
  ).toBeTruthy();
});

it('is not there for what is to come, is complete or is in the Trash', async () => {
  await show({ remindAt: inMinutes(5) });
  expect(band()).toBeNull();
  cleanup();
  await show({ done: true, rangAt: inMinutes(-5), completedAt: inMinutes(-1) });
  expect(band()).toBeNull();
  cleanup();
  await show({}, { trashedAt: inMinutes(-1) });
  expect(band()).toBeNull();
});

it('cannot complete anything while the note is locked offline', async () => {
  net.online = false;
  await show();
  expect(tick().getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(tick());
  expect(completeReminderApi).not.toHaveBeenCalled();
});
