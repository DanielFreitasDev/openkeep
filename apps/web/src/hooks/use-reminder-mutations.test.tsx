// @vitest-environment happy-dom
import type { FullNote, Reminder } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/api.js';
import { readUnmade, saveUnmade, type UnmadeNote } from '../lib/drafts.js';
import { inOrder } from '../lib/note-queue.js';
import { notesQuery } from '../lib/notes-api.js';
import * as remindersApi from '../lib/reminders-api.js';
import { useReminderMutations } from './use-reminder-mutations.js';

vi.mock('../lib/reminders-api.js', () => ({
  setReminderApi: vi.fn(),
  completeReminderApi: vi.fn(),
  deleteReminderApi: vi.fn(),
  dismissReminderApi: vi.fn(),
}));

const HOUR = 3_600_000;
const inHours = (n: number) => new Date(Date.now() + n * HOUR).toISOString();
const reminder = (more: Partial<Reminder> = {}): Reminder => ({
  remindAt: inHours(-1),
  allDay: false,
  rrule: null,
  timezone: 'America/Fortaleza',
  snoozedUntil: null,
  rangAt: null,
  done: false,
  completedAt: null,
  ...more,
});

let qc: QueryClient;
const shown = () => qc.getQueryData(notesQuery.queryKey)?.[0]?.reminder;

function mutations(first: Reminder | null) {
  // The app's client asks again by itself, too.
  const again = { retry: 1, retryDelay: 1 };
  qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity }, mutations: again } });
  qc.setQueryData(notesQuery.queryKey, [{ id: 'n1', reminder: first } as FullNote]);
  return renderHook(() => useReminderMutations(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    ),
  }).result.current;
}

/** Answers later, so that what is on the screen meanwhile can be looked at. */
function held<T>() {
  let answer!: (value: T) => void;
  let refuse!: (error: Error) => void;
  const promise = new Promise<T>((resolve, reject) => {
    answer = resolve;
    refuse = reject;
  });
  return { promise, answer, refuse };
}
const settled = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));
const no = new ApiError({ type: 'about:blank', title: 'x', status: 500, code: 'internal_error' });

beforeEach(() => vi.resetAllMocks());

describe('marking a reminder as complete', () => {
  it('is over at once when it does not repeat', async () => {
    const server = held<Reminder>();
    vi.mocked(remindersApi.completeReminderApi).mockReturnValue(server.promise);
    const m = mutations(reminder());
    act(() => m.complete.mutate('n1'));
    await settled();
    expect(shown()).toMatchObject({ done: true, completedAt: expect.any(String) });

    const answered = reminder({ done: true, completedAt: inHours(0) });
    server.answer(answered);
    await settled();
    expect(shown()).toEqual(answered);
  });

  it('shows the next time of one that repeats, and leaves the server to find it when unknown', async () => {
    const server = held<Reminder>();
    vi.mocked(remindersApi.completeReminderApi).mockReturnValue(server.promise);
    const next = inHours(23);
    // It rang: the server has already moved it on.
    let m = mutations(reminder({ rrule: 'FREQ=DAILY', remindAt: next, rangAt: inHours(-1) }));
    act(() => m.complete.mutate('n1'));
    await settled();
    expect(shown()).toMatchObject({ remindAt: next, rangAt: null, done: false, completedAt: null });

    // It has just gone by and nothing here knows when it comes again.
    const due = reminder({ rrule: 'FREQ=DAILY' });
    m = mutations(due);
    act(() => m.complete.mutate('n1'));
    await settled();
    expect(shown()).toEqual(due);
  });
});

describe('one set or taken off by hand, on a note still to be given one since it was composed', () => {
  const composed = { remindAt: inHours(2), timezone: 'America/Fortaleza' };
  const other = { ...composed, remindAt: inHours(5) };
  const owed = (more: Partial<UnmadeNote> = {}) => {
    const note = { id: 'n1' } as UnmadeNote['note'];
    saveUnmade({ note, labelIds: [], reminder: composed, invites: [], ...more });
  };

  it('takes its place', async () => {
    const m = mutations(null);
    owed({ made: true });
    act(() => m.set.mutate({ noteId: 'n1', body: composed, owed: true }));
    await settled();
    expect(readUnmade('n1')?.reminder).toEqual(composed);
    act(() => m.set.mutate({ noteId: 'n1', body: other }));
    await settled();
    expect(readUnmade('n1')).toBeNull();
    owed({ made: true });
    act(() => m.remove.mutate('n1'));
    await settled();
    expect(readUnmade('n1')).toBeNull();
  });

  it.each([
    ['set', 'made'],
    ['set', 'refused, and may be there all the same'],
    ['remove', 'made'],
  ] as const)('%s waits for the note to be %s, and is kept with it', async (by, fate) => {
    const m = mutations(null);
    owed();
    const server = held<unknown>();
    const making = inOrder('n1', () => server.promise).catch(() => {});
    act(() => {
      if (by === 'set') m.set.mutate({ noteId: 'n1', body: other });
      else m.remove.mutate('n1');
    });
    await settled();
    const request = by === 'set' ? remindersApi.setReminderApi : remindersApi.deleteReminderApi;
    expect(request).not.toHaveBeenCalled();
    // Where whoever makes the note finds it, if this page is closed by then.
    expect(readUnmade('n1')?.reminder).toEqual(by === 'set' ? other : null);
    if (fate === 'made') server.answer({});
    else server.refuse(no);
    await act(() => making);
    await settled();
    expect(request).toHaveBeenCalledOnce();
    expect(readUnmade('n1')?.reminder).toBeNull();
  });
});

it('one taken off right after it was set is off in the end', async () => {
  const server = held<Reminder>();
  vi.mocked(remindersApi.setReminderApi).mockReturnValue(server.promise);
  const m = mutations(null);
  act(() => m.set.mutate({ noteId: 'n1', body: { remindAt: inHours(2), timezone: 'UTC' } }));
  await settled();
  act(() => m.remove.mutate('n1'));
  await settled();
  expect(remindersApi.deleteReminderApi).not.toHaveBeenCalled();
  server.answer(reminder());
  await settled();
  expect(remindersApi.deleteReminderApi).toHaveBeenCalledOnce();
});

it.each(['set', 'complete', 'remove'] as const)(
  'asks for the notes again when the server refuses to %s a reminder',
  async (change) => {
    vi.mocked(remindersApi.setReminderApi).mockRejectedValue(no);
    vi.mocked(remindersApi.completeReminderApi).mockRejectedValue(no);
    vi.mocked(remindersApi.deleteReminderApi).mockRejectedValue(no);
    const m = mutations(reminder());
    const asked = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();
    act(() => {
      if (change === 'set') {
        const body = { remindAt: inHours(2), timezone: 'America/Fortaleza' };
        m.set.mutate({ noteId: 'n1', body });
      } else m[change].mutate('n1');
    });
    await vi.waitFor(() => expect(asked).toHaveBeenCalledWith({ queryKey: notesQuery.queryKey }));
    // In the note's queue they have had their turn.
    if (change === 'set') expect(remindersApi.setReminderApi).toHaveBeenCalledOnce();
    if (change === 'remove') expect(remindersApi.deleteReminderApi).toHaveBeenCalledOnce();
  },
);
