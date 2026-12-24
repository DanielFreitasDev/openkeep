import type { FullNote } from '@openkeep/shared';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notesQuery } from './notes-api.js';

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('./api.js', async (importOriginal) => ({ ...(await importOriginal<object>()), api }));

const note = (id: string, over: Partial<FullNote> = {}) =>
  ({ id, title: id, archived: false, trashedAt: null, ...over }) as FullNote;

const KEY = notesQuery.queryKey;

/** The server's lists, each handed over when the test says so. */
function server() {
  const waiting: ((list: FullNote[]) => void)[] = [];
  api.mockImplementation(() => new Promise((resolve) => waiting.push(resolve)));
  return {
    asked: () => api.mock.calls.length,
    answer: async (list: FullNote[]) => {
      waiting.shift()!(list);
      await new Promise((r) => setTimeout(r, 0));
    },
  };
}

const client = (list?: FullNote[]) => {
  const qc = new QueryClient();
  if (list) qc.setQueryData(KEY, list);
  return qc;
};
const ask = (qc: QueryClient) => qc.fetchQuery({ ...notesQuery, staleTime: 0 });
const titles = (qc: QueryClient) => qc.getQueryData(KEY)!.map((n) => n.title);
const change = (qc: QueryClient, id: string, over: Partial<FullNote>) =>
  qc.setQueryData(KEY, (old) => old!.map((n) => (n.id === id ? { ...n, ...over } : n)));

/** A write on its way to the server, which answers it at `accept`. */
function write(qc: QueryClient, variables: unknown, mutationKey?: string[]) {
  let accept = () => {};
  const answer = new Promise<void>((resolve) => (accept = resolve));
  const sent = qc
    .getMutationCache()
    .build(qc, { mutationKey, mutationFn: () => answer })
    .execute(variables as never);
  return { sent, accept };
}

afterEach(() => {
  api.mockReset();
});

describe('a list of notes that was read before something that happened here since', () => {
  it('does not take back what a write has changed', async () => {
    const { answer, asked } = server();
    const qc = client([note('a'), note('b')]);
    const list = ask(qc);
    change(qc, 'a', { title: 'a, typed meanwhile' });
    await answer([note('a'), note('b', { title: 'b, from another device' })]);
    await list;
    expect(titles(qc)).toEqual(['a, typed meanwhile', 'b, from another device']);
    expect(asked()).toBe(1);
  });

  it('is not believed over a write made just before it and answered since', async () => {
    const { answer, asked } = server();
    const qc = client([note('a', { archived: true })]);
    const { sent, accept } = write(qc, { id: 'a', patch: { archived: true } });
    const list = ask(qc);
    accept();
    await sent;
    await answer([note('a')]);
    // It says something else than what is here: the next one settles it.
    expect(asked()).toBe(2);
    await answer([note('a', { archived: true, title: 'a, renamed on another device' })]);
    await list;
    expect(qc.getQueryData(KEY)).toEqual([
      note('a', { archived: true, title: 'a, renamed on another device' }),
    ]);
  });

  it('keeps a note made meanwhile, and does not bring back one that went', async () => {
    const { answer } = server();
    const qc = client([note('a'), note('gone')]);
    const list = ask(qc);
    qc.setQueryData(KEY, [note('new'), qc.getQueryData(KEY)![0]!]);
    await answer([note('a'), note('gone')]);
    await list;
    expect(titles(qc).sort()).toEqual(['a', 'new']);
  });

  it('keeps a note made before the first list came', async () => {
    const { answer } = server();
    const qc = client();
    const list = ask(qc);
    qc.setQueryData(KEY, [note('new')]);
    await answer([note('a')]);
    await list;
    expect(titles(qc).sort()).toEqual(['a', 'new']);
  });

  it('leaves the Trash empty when it was emptied meanwhile', async () => {
    const { answer } = server();
    const qc = client([note('a')]);
    const { sent, accept } = write(qc, undefined, ['notes', 'emptyTrash']);
    const list = ask(qc);
    accept();
    await sent;
    await answer([note('a'), note('b', { trashedAt: '2026-12-23T07:00:00.000Z' })]);
    await list;
    expect(titles(qc)).toEqual(['a']);
  });

  it('is asked for again when it knew more of a note that changed here', async () => {
    const { answer, asked } = server();
    const qc = client([note('a')]);
    const list = ask(qc);
    change(qc, 'a', { archived: true });
    await answer([note('a', { title: 'a, renamed on another device' })]);
    expect(asked()).toBe(2);
    await answer([note('a', { title: 'a, renamed on another device', archived: true })]);
    await list;
    expect(qc.getQueryData(KEY)).toEqual([
      note('a', { title: 'a, renamed on another device', archived: true }),
    ]);
  });

  it('is not asked for forever while the note goes on changing', async () => {
    const { answer, asked } = server();
    const qc = client([note('a')]);
    const list = ask(qc);
    for (const n of [1, 2, 3]) {
      change(qc, 'a', { title: `here ${n}` });
      await answer([note('a', { title: `there ${n}` })]);
    }
    await list;
    expect(asked()).toBe(3);
    expect(titles(qc)).toEqual(['here 3']);
  });
});
