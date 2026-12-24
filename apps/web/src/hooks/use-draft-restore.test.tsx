// @vitest-environment happy-dom
import { contentHash, type FullNote, type SetReminder } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { ApiError } from '../lib/api.js';
import {
  listNoteDraftIds,
  listUnmadeIds,
  markRefusedRow,
  readNoteDraft,
  saveNoteDraftFields,
  saveNoteDraftItems,
  saveUnmade,
  type UnmadeNote,
} from '../lib/drafts.js';
import {
  noteMutationKeys,
  registerNoteMutationDefaults,
  writeNote,
} from '../lib/note-mutation-defaults.js';
import { notesQuery } from '../lib/notes-api.js';
import { PAGE } from '../lib/page.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useDraftRestore } from './use-draft-restore.js';

const { asked } = vi.hoisted(() => {
  const held = [{ name: 'openkeep:page:another tab' }];
  const locks = { request: async () => undefined, query: async () => ({ held }) };
  Object.defineProperty(navigator, 'locks', { value: locks });
  return { asked: vi.fn() };
});
vi.mock('../lib/api.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: asked,
}));

const NOW = Date.parse('2026-12-23T11:00:00.000Z');
const LOOKS = { color: 'default' as const, background: 'none' as const };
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

beforeAll(() => initI18n('en'));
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
  // Refused before the page closed; another device has gone on with the list.
  saveNoteDraftItems('refused', [row('milk', 'milk', 'goat milk'), row('rice', 'rice', 'old')]);
  markRefusedRow('refused', 'milk');
  // So is a new item, whatever the list called it when it was opened again.
  saveNoteDraftItems('refused-item', [row('milk', 'milk', 'milk'), row('eggs', 'eggs', 'eggs')]);
  markRefusedRow('refused-item', 'eggs', { unmade: true });
  // Their making was refused; one was written in after that.
  const reminder: SetReminder = { remindAt: '2026-12-24T11:00:00.000Z', timezone: 'UTC' };
  const unmade = (id: string, over: Partial<UnmadeNote> = {}) =>
    saveUnmade({
      note: { id, type: 'text', title: id, bodyHtml: '', items: [], pinned: false, ...LOOKS },
      ...{ labelIds: [], reminder: null, invites: [], ...over },
    });
  const ana = { email: 'ana@example.com', role: 'collaborator' as const };
  unmade('made', { labelIds: ['L'], reminder, invites: [ana] });
  saveNoteDraftFields('made', { title: 'made, and more' }, { title: 'made' });
  unmade('left', { archived: true, openIn: 'a tab that was closed' });
  // Nobody has finished writing these two.
  unmade('half', { openIn: PAGE });
  unmade('half, elsewhere', { openIn: 'another tab' });
  // This one is still in the outbox, which sends it by itself.
  unmade('queued', { reminder });

  const later = '2026-12-23T11:30:00.000Z';
  const refused = [list('refused', later), list('refused-item', later)];
  const same = [list('list'), list('older', later), ...refused];
  // Another device has changed the text: this one still has the copy it wrote on.
  const onServer = [...same, note('text', { bodyHtml: '<p>theirs</p>' })];
  const onDevice = [...same, note('text', { bodyHtml: '<p>before</p>' }), note('deleted', {})];
  let refusals = 1;
  asked.mockImplementation(async (path: string, init?: { method: string; body: object }) => {
    // The answers come one after the other, as over a network.
    await new Promise((resolve) => setTimeout(resolve, 10 * asked.mock.calls.length));
    if (!init) return onServer;
    if (!path.includes('/items')) {
      const { id = path.split('/')[3] ?? '' } = (init.body ?? {}) as { id?: string };
      if (id === 'made' && refusals-- > 0) {
        throw new ApiError({
          type: 'about:blank',
          title: 'x',
          status: 500,
          code: 'internal_error',
        });
      }
      return { ...(onServer.find((n) => n.id === id) ?? note(id, {})), ...init.body };
    }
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
  void writeNote(qc, noteMutationKeys.create, note('queued', { title: 'queued' }));
  render(
    <QueryClientProvider client={qc}>
      <Restore />
    </QueryClientProvider>,
  );

  // On the board at once, before anybody is asked.
  const painted = (id: string) => qc.getQueryData(notesQuery.queryKey)?.find((n) => n.id === id);
  expect(painted('list')?.items.map((i) => i.text)).toContain('oat milk');
  expect(painted('older')?.items[0]?.text).toBe('milk');
  expect(painted('text')?.bodyHtml).toBe('<p>mine</p>');

  const writes = () =>
    asked.mock.calls.flatMap(([path, init]) =>
      init ? [[`${init.method} ${path.replace('/api/notes', '')}`, init.body]] : [],
    );
  const making = (id: string, title = id) => ['POST ', expect.objectContaining({ id, title })];
  // The one refused again says so, and comes with all that was its own.
  await waitFor(() => expect(useSnackbarStore.getState().current?.actionLabel).toBe('Retry'));
  useSnackbarStore.getState().act();
  await waitFor(() => expect(listUnmadeIds().sort()).toEqual(['half', 'half, elsewhere']));
  // The first try and its label are two more.
  await waitFor(() => expect(writes()).toHaveLength(15));
  expect(writes()).toEqual(
    expect.arrayContaining([
      ['PATCH /list/items/milk', { text: 'oat milk' }],
      ['POST /list/items', expect.objectContaining({ id: 'k-bread', text: 'bread' })],
      [
        'PATCH /text',
        // What it was written on goes along, for the server to merge the two.
        expect.objectContaining({
          bodyHtml: '<p>mine</p>',
          base: { bodyHtml: contentHash('<p>before</p>') },
          baseText: { bodyHtml: '<p>before</p>' },
        }),
      ],
      ['PATCH /refused/items/milk', { text: 'goat milk' }],
      ['POST /refused-item/items', expect.objectContaining({ id: 'eggs', text: 'eggs' })],
      making('queued'),
      ['PUT /queued/reminder', reminder],
      making('left'),
      ['PATCH /left/state', { archived: true }],
      making('made', 'made, and more'),
      ['PUT /made/labels/L', undefined],
      ['PUT /made/reminder', reminder],
      ['POST /made/collaborators', ana],
    ]),
  );
  // The next start has nothing to send, and lets go of the copy that got old.
  await waitFor(() => expect(readNoteDraft('refused')?.items?.refused).toEqual([]));
  await waitFor(() => expect(listNoteDraftIds()).toEqual(['refused']));
});
