// @vitest-environment happy-dom
import { contentHash, type FullNote } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { listNoteDraftIds, saveNoteDraftFields, saveNoteDraftItems } from '../lib/drafts.js';
import { registerNoteMutationDefaults } from '../lib/note-mutation-defaults.js';
import { notesQuery } from '../lib/notes-api.js';
import { useDraftRestore } from './use-draft-restore.js';

const { asked } = vi.hoisted(() => ({ asked: vi.fn() }));
vi.mock('../lib/api.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: asked,
}));

const NOW = Date.parse('2026-12-23T11:00:00.000Z');
const item = (id: string, text: string) => ({
  id,
  text,
  html: '',
  checked: false,
  indent: 0 as const,
  position: 'a0',
});
const row = (id: string | null, key: string, text: string) => ({ ...item(key, text), id, key });
const note = (id: string, over: object, updatedAt = '2026-12-23T10:00:00.000Z') =>
  ({
    id,
    type: 'text',
    title: '',
    bodyHtml: '',
    items: [],
    labelIds: [],
    attachments: [],
    collaborators: [],
    role: 'owner',
    trashedAt: null,
    updatedAt,
    ...over,
  }) as unknown as FullNote;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

// One test, as one start of the app does all of it.
it('sends what the server never got of the texts and lists, and forgets the rest', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  const list = (id: string, updatedAt?: string) =>
    note(id, { type: 'list', items: [item('milk', 'milk'), item('rice', 'rice')] }, updatedAt);
  saveNoteDraftItems('list', [
    row('milk', 'milk', 'oat milk'),
    row('rice', 'rice', 'rice'),
    row(null, 'k-bread', 'bread'),
    row(null, 'k-blank', '  '),
    row('gone', 'gone', 'deleted on another device'),
  ]);
  saveNoteDraftItems('older', [row('milk', 'milk', 'soy milk')]);
  saveNoteDraftFields('text', { bodyHtml: '<p>mine</p>' }, { bodyHtml: '<p>before</p>' });
  saveNoteDraftFields('deleted', { title: 'mine' }, { title: '' });

  const same = [list('list'), list('older', '2026-12-23T11:30:00.000Z')];
  // Another device has changed the text: this one still has the copy it wrote on.
  const onServer = [...same, note('text', { bodyHtml: '<p>theirs</p>' })];
  const onDevice = [...same, note('text', { bodyHtml: '<p>before</p>' }), note('deleted', {})];
  asked.mockImplementation(async (path: string, init?: { method: string; body: object }) => {
    // The answers come one after the other, as over a network.
    await new Promise((resolve) => setTimeout(resolve, 10 * asked.mock.calls.length));
    if (!init) return onServer;
    if (!path.includes('/items')) return { ...onServer[2], ...init.body };
    const saved = { ...item('milk', ''), ...init.body };
    return init.method === 'PATCH' ? { item: saved, cascaded: [] } : saved;
  });
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  registerNoteMutationDefaults(qc);
  qc.setQueryData(notesQuery.queryKey, onDevice);
  const Restore = () => {
    useDraftRestore();
    return null;
  };
  render(
    <QueryClientProvider client={qc}>
      <Restore />
    </QueryClientProvider>,
  );

  // On the board at once, before anybody is asked.
  const [first, second, third] = qc.getQueryData(notesQuery.queryKey) ?? [];
  expect(first?.items.map((i) => i.text)).toContain('oat milk');
  expect(second?.items[0]?.text).toBe('milk');
  expect(third?.bodyHtml).toBe('<p>mine</p>');

  const writes = () => asked.mock.calls.filter(([, init]) => init);
  await waitFor(() => expect(writes()).toHaveLength(3));
  expect(writes()).toEqual(
    expect.arrayContaining([
      ['/api/notes/list/items/milk', { method: 'PATCH', body: { text: 'oat milk' } }],
      [
        '/api/notes/list/items',
        { method: 'POST', body: expect.objectContaining({ id: 'k-bread', text: 'bread' }) },
      ],
      [
        '/api/notes/text',
        {
          method: 'PATCH',
          // What it was written on goes along, for the server to merge the two.
          body: expect.objectContaining({
            bodyHtml: '<p>mine</p>',
            base: { bodyHtml: contentHash('<p>before</p>') },
            baseText: { bodyHtml: '<p>before</p>' },
          }),
        },
      ],
    ]),
  );
  await waitFor(() => expect(listNoteDraftIds()).toEqual([]));
});
