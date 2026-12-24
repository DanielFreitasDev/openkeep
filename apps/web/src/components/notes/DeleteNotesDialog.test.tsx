// @vitest-environment happy-dom
import type { FullNote } from '@openkeep/shared';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { initI18n, resources } from '../../i18n/index.js';
import { boardActions } from '../../lib/board-actions.js';
import { googleIntegrationQuery } from '../../lib/google-api.js';
import { registerNoteMutationDefaults } from '../../lib/note-mutation-defaults.js';
import { notesQuery } from '../../lib/notes-api.js';
import { sessionQuery } from '../../lib/queries.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { useUiStore } from '../../stores/ui.js';
import { DeletePrompt } from './DeleteNotesDialog.js';

const { asked } = vi.hoisted(() => ({ asked: vi.fn() }));
vi.mock('../../lib/api.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: asked,
}));

const i18n = createInstance();
beforeAll(async () => {
  await initI18n('en');
  await i18n.use(initReactI18next).init({
    lng: 'en',
    resources,
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
});

const ME = 'me';
const note = (id: string, over: Partial<FullNote> = {}) =>
  ({
    id,
    type: 'text',
    title: id,
    bodyHtml: '',
    items: [],
    labelIds: [],
    attachments: [],
    collaborators: [{ userId: ME, role: 'owner' }],
    role: 'owner',
    pinned: false,
    archived: false,
    trashedAt: null,
    position: 'a0',
    reminder: null,
    ...over,
  }) as unknown as FullNote;
const reminded = { reminder: { remindAt: '2027-01-01T08:00:00.000Z' } } as Partial<FullNote>;
const shared = {
  collaborators: [
    { userId: ME, role: 'owner' },
    { userId: 'friend', role: 'editor' },
  ],
} as Partial<FullNote>;

let qc: QueryClient;
const start = (notes: FullNote[], { tasksSync = true } = {}) => {
  qc.setQueryData(notesQuery.queryKey, notes);
  qc.setQueryData(sessionQuery.queryKey, { user: { id: ME } } as never);
  qc.setQueryData(googleIntegrationQuery.queryKey, { tasksSync } as never);
  render(
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>
        <DeletePrompt />
      </I18nextProvider>
    </QueryClientProvider>,
  );
  act(() => boardActions(qc).remove(notes));
};
const question = () => screen.queryByRole('alertdialog');
const press = (name: string) =>
  act(async () => fireEvent.click(screen.getByRole('button', { name })));
/** What was asked of the server, in order. */
const requests = () =>
  asked.mock.calls.map(([url, options]) => `${options?.method ?? 'GET'} ${url}`);
const gone = (id: string) => qc.getQueryData(notesQuery.queryKey)?.find((n) => n.id === id);

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  registerNoteMutationDefaults(qc);
  asked.mockReset();
  asked.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  useUiStore.setState({ deletePrompt: null });
  useSnackbarStore.setState({ current: null });
  qc.clear();
});

it('asks about the task a reminder has in Google Tasks, and takes both', async () => {
  start([note('a', reminded)]);
  expect(question()?.textContent).toContain('Delete note and task reminder?');
  expect(question()?.textContent).toContain(
    'The reminder on this note has an associated task saved in Google Tasks.',
  );
  await press('Delete both');
  await waitFor(() => expect(requests()).toEqual(['POST /api/notes/a/trash']));
  expect(question()).toBeNull();
  // Coming back, it still has its reminder.
  expect(gone('a')).toMatchObject({ trashedAt: expect.any(String), reminder: reminded.reminder });
});

it('lets go of the task before the note leaves without it', async () => {
  let answer = () => {};
  asked.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        answer = resolve;
      }),
  );
  start([note('a', reminded), note('b')]);
  expect(question()?.textContent).toContain('Delete notes and task reminders?');
  await press('Delete note only');
  expect(requests()).toEqual(['DELETE /api/notes/a/reminder?keepTask=true']);
  expect(gone('a')?.trashedAt).toBeNull();
  await act(async () => answer());
  await waitFor(() =>
    expect(requests().slice(1)).toEqual(['POST /api/notes/a/trash', 'POST /api/notes/b/trash']),
  );
  expect(gone('a')?.reminder).toBeNull();
});

it('leaves the note where it is when its task could not be let go of', async () => {
  asked.mockRejectedValueOnce(new Error('no answer'));
  start([note('a', reminded)]);
  await press('Delete note only');
  await waitFor(() => expect(useSnackbarStore.getState().current?.message).toBeTruthy());
  expect(requests()).toHaveLength(1);
  expect(gone('a')).toMatchObject({ trashedAt: null, reminder: reminded.reminder });
});

it('asks about the people first, and then about the task', async () => {
  start([note('a', { ...shared, ...reminded })]);
  expect(question()?.textContent).toContain('Delete note?');
  await press('Delete');
  expect(question()?.textContent).toContain('Delete note and task reminder?');
  expect(requests()).toEqual([]);
  // Its × calls everything off.
  await press('Cancel');
  expect(question()).toBeNull();
  expect(useUiStore.getState().deletePrompt).toBeNull();
  expect(requests()).toEqual([]);
});

it('does not ask when the reminder is only ours, or Google is out of reach', async () => {
  start([note('a', reminded)], { tasksSync: false });
  expect(question()).toBeNull();
  await waitFor(() => expect(requests()).toEqual(['POST /api/notes/a/trash']));
  cleanup();
  onlineManager.setOnline(false);
  start([note('b', reminded)]);
  expect(question()).toBeNull();
});
