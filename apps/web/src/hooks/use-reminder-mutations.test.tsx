// @vitest-environment happy-dom
import type { FullNote, Reminder } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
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

it.each(['set', 'complete', 'remove'] as const)(
  'asks for the notes again when the server refuses to %s a reminder',
  async (change) => {
    const refused = new Error('no');
    vi.mocked(remindersApi.setReminderApi).mockRejectedValue(refused);
    vi.mocked(remindersApi.completeReminderApi).mockRejectedValue(refused);
    vi.mocked(remindersApi.deleteReminderApi).mockRejectedValue(refused);
    const m = mutations(reminder());
    const asked = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();
    act(() => {
      if (change === 'set') {
        const body = { remindAt: inHours(2), timezone: 'America/Fortaleza' };
        m.set.mutate({ noteId: 'n1', body });
      } else m[change].mutate('n1');
    });
    await settled();
    expect(asked).toHaveBeenCalledWith({ queryKey: notesQuery.queryKey });
  },
);
