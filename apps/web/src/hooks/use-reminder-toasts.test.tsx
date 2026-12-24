// @vitest-environment happy-dom
import type { FullNote } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook } from '@testing-library/react';
import { createInstance } from 'i18next';
import type { ReactNode } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resources } from '../i18n/index.js';
import { notesQuery } from '../lib/notes-api.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useReminderToasts } from './use-reminder-toasts.js';

const { dismissReminderApi } = vi.hoisted(() => ({ dismissReminderApi: vi.fn(async () => {}) }));
vi.mock('../lib/reminders-api.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  dismissReminderApi,
}));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

async function withReminder(reminder: object, note: object = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  qc.setQueryData(notesQuery.queryKey, [
    {
      id: 'n1',
      title: 'Bills',
      trashedAt: null,
      reminder: { snoozedUntil: null, rangAt: null, completedAt: null, done: false, ...reminder },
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
  renderHook(() => useReminderToasts(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>
        <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
      </QueryClientProvider>
    ),
  });
}
const said = () => useSnackbarStore.getState().current?.message;

beforeEach(() => useSnackbarStore.setState({ current: null }));
afterEach(() => {
  cleanup();
  dismissReminderApi.mockClear();
});

it('says a reminder that has just gone by', async () => {
  await withReminder({ remindAt: minutesAgo(1) });
  expect(said()).toBe('Reminder: Bills');
});

it('has nothing to say about one already marked as complete', async () => {
  await withReminder({ remindAt: minutesAgo(1), done: true, completedAt: minutesAgo(0) });
  expect(said()).toBeUndefined();
  expect(dismissReminderApi).not.toHaveBeenCalled();
});

it('leaves alone one of long ago, and one in the Trash', async () => {
  await withReminder({ remindAt: minutesAgo(11) });
  expect(said()).toBeUndefined();
  cleanup();
  await withReminder({ remindAt: minutesAgo(1) }, { trashedAt: minutesAgo(5) });
  expect(said()).toBeUndefined();
});
