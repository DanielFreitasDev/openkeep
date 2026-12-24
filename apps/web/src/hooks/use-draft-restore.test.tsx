// @vitest-environment happy-dom
import { contentHash, type FullNote, type SetReminder } from '@openkeep/shared';
import { hydrate, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { ApiError } from '../lib/api.js';
import {
  listNoteDraftIds,
  listUnmadeIds,
  markRefusedRow,
  readNoteDraft,
  readUnmade,
  saveNoteDraftFields,
  saveNoteDraftItems,
  saveUnmade,
  type UnmadeNote,
} from '../lib/drafts.js';
import { useTakeovers } from '../lib/local-persist.js';
import { noteMutationKeys, registerNoteMutationDefaults } from '../lib/note-mutation-defaults.js';
import { notesQuery } from '../lib/notes-api.js';
import { PAGE, takeOver } from '../lib/page.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useDraftRestore } from './use-draft-restore.js';

const { asked, open } = vi.hoisted(() => {
  const open = new Set(['another tab']);
  const request = async (name: string, _: LockOptions, granted: (lock: object | null) => unknown) =>
    void granted(open.has(name.replace('openkeep:page:', '')) ? null : { name });
  Object.defineProperty(navigator, 'locks', { value: { request } });
  return { asked: vi.fn(), open };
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

/** What this one has just put on the disk was written in another tab. */
const writtenIn = (tab: string) => {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    localStorage.setItem(key, localStorage.getItem(key)!.replaceAll(PAGE, tab));
  }
};
const making = (id: string) => ({
  ...{ id, type: 'text' as const, title: id, bodyHtml: '', items: [], pinned: false },
  ...LOOKS,
});
const unmade = (id: string, over: Partial<UnmadeNote> = {}) =>
  saveUnmade({ note: making(id), labelIds: [], reminder: null, invites: [], ...over });
const writes = () =>
  asked.mock.calls.flatMap(([path, init]) =>
    init ? [[`${init.method} ${path.replace('/api/notes', '')}`, init.body]] : [],
  );
const created = (id: string, title = id) => ['POST ', expect.objectContaining({ id, title })];

/** The app starts, or has been running, with these notes on the board. */
function start(notes: FullNote[], before: (qc: QueryClient) => void = () => {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  registerNoteMutationDefaults(qc);
  qc.setQueryData(notesQuery.queryKey, notes);
  before(qc);
  const Restore = () => {
    useDraftRestore();
    return null;
  };
  render(
    <QueryClientProvider client={qc}>
      <Restore />
    </QueryClientProvider>,
  );
  return qc;
}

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
  writtenIn('a tab that was closed');
  // Another tab still has these two open, and sends them by itself.
  for (const id of ['open elsewhere', 'made elsewhere']) {
    saveNoteDraftFields(id, { title: 'mine' }, { title: '' });
  }
  writtenIn('another tab');
  // Their making was refused; one was written in after that.
  const reminder: SetReminder = { remindAt: '2026-12-24T11:00:00.000Z', timezone: 'UTC' };
  const ana = { email: 'ana@example.com', role: 'collaborator' as const };
  unmade('made', { labelIds: ['L'], reminder, invites: [ana] });
  saveNoteDraftFields('made', { title: 'made, and more' }, { title: 'made' });
  unmade('left', { archived: true, openIn: 'a tab that was closed' });
  // Nobody has finished writing these two.
  unmade('half', { openIn: PAGE });
  unmade('half, elsewhere', { openIn: 'another tab' });
  // This one is still in the outbox, which sends it by itself.
  unmade('queued', { reminder, openIn: 'a tab that was closed' });
  // So does the version before this one, but for the labels.
  const old = { note: making('old'), labelIds: ['L'], reminder: null, savedAt: NOW };
  localStorage.setItem('openkeep:draft:composer', JSON.stringify(old));
  // The server has made these: they are only owed what comes after that.
  const made = { made: true, labelsQueued: true, labelIds: ['L'], reminder };
  unmade('without the label by now', made);
  unmade('reminder fails', { ...made, invites: [ana] });
  unmade('reminder refused', made);
  unmade('thrown away', { ...made, trashed: true });
  unmade('taken back', { ...made, trashed: false });
  unmade('deleted', made);

  const later = '2026-12-23T11:30:00.000Z';
  const refused = [list('refused', later), list('refused-item', later)];
  const same = [list('list'), list('older', later), ...refused];
  // Another device has changed the text: this one still has the copy it wrote on.
  const onServer = [
    ...same,
    note('text', { bodyHtml: '<p>theirs</p>' }),
    note('open elsewhere', {}),
    note('without the label by now', {}),
    note('reminder fails', {}),
    note('reminder refused', {}),
    note('thrown away', { trashedAt: later }),
    // The outbox is about to restore it.
    note('taken back', { trashedAt: later }),
  ];
  const onDevice = [...same, note('text', { bodyHtml: '<p>before</p>' }), note('deleted', {})];
  const problem = { type: 'about:blank', title: 'x', status: 500, code: 'internal_error' };
  let refusals = 1;
  asked.mockImplementation(async (path: string, init?: { method: string; body: object }) => {
    // The answers come one after the other, as over a network, and the list of
    // notes last: without those that the outbox is making meanwhile.
    await new Promise((resolve) => setTimeout(resolve, init ? 10 * asked.mock.calls.length : 60));
    if (!init) return onServer;
    if (!path.includes('/items')) {
      const { id = path.split('/')[3] ?? '' } = (init.body ?? {}) as { id?: string };
      if (path.includes('refused/reminder')) throw new ApiError({ ...problem, status: 400 });
      if (path.includes('fails/reminder') || (id === 'made' && refusals-- > 0)) {
        throw new ApiError(problem);
      }
      return { ...(onServer.find((n) => n.id === id) ?? note(id, {})), ...init.body };
    }
    const saved = { ...item('milk', ''), ...init.body };
    return init.method === 'PATCH' ? { item: saved, cascaded: [] } : saved;
  });
  const paused = { status: 'pending' as const, isPaused: true, submittedAt: 1 };
  const none = { context: undefined, data: undefined, error: null, failureReason: null };
  const mutations = ['queued', 'old'].map((id) => ({
    mutationKey: [...noteMutationKeys.create],
    state: { ...none, ...paused, failureCount: 0, variables: making(id) },
  }));
  const qc = start(onDevice, (client) => {
    hydrate(client, { mutations, queries: [] });
    void client.resumePausedMutations();
  });

  // On the board at once, before anybody is asked.
  const painted = (id: string) => qc.getQueryData(notesQuery.queryKey)?.find((n) => n.id === id);
  expect(painted('list')?.items.map((i) => i.text)).toContain('oat milk');
  expect(painted('older')?.items[0]?.text).toBe('milk');
  expect(painted('text')?.bodyHtml).toBe('<p>mine</p>');

  // The one refused again says so, and comes with all that was its own.
  await waitFor(() => expect(useSnackbarStore.getState().current?.actionLabel).toBe('Retry'));
  useSnackbarStore.getState().act();
  const still = ['half', 'half, elsewhere', 'reminder fails'];
  await waitFor(() => expect(listUnmadeIds().sort()).toEqual(still));
  // The first try and its label are two more.
  await waitFor(() => expect(writes()).toHaveLength(22));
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
      created('queued'),
      ['PUT /queued/reminder', reminder],
      created('old'),
      ['PUT /old/labels/L', undefined],
      ['PUT /without the label by now/reminder', reminder],
      ['PUT /taken back/reminder', reminder],
      ['PUT /reminder refused/reminder', reminder],
      ['PUT /reminder fails/reminder', reminder],
      ['POST /reminder fails/collaborators', ana],
      created('left'),
      ['PATCH /left/state', { archived: true }],
      created('made', 'made, and more'),
      ['PUT /made/labels/L', undefined],
      ['PUT /made/reminder', reminder],
      ['POST /made/collaborators', ana],
    ]),
  );
  // Whichever tab starts next asks for that one again, and invites nobody twice.
  await waitFor(() => expect(readUnmade('reminder fails')?.openIn).toBeUndefined());
  expect(readUnmade('reminder fails')).toMatchObject({ reminder, invites: [] });
  // The next start has nothing to send, and lets go of the copy that got old.
  await waitFor(() => expect(readNoteDraft('refused')?.items?.refused).toEqual([]));
  const elsewhere = ['made elsewhere', 'open elsewhere'];
  await waitFor(() => expect(listNoteDraftIds().sort()).toEqual([...elsewhere, 'refused']));
});

it('sends what another tab left once it takes over from it, and nothing of what is typed here', async () => {
  saveNoteDraftFields('both', { title: 'theirs' }, { title: '' });
  saveNoteDraftItems('list', [row(null, 'bread', 'bread')]);
  unmade('left', { openIn: 'another tab' });
  writtenIn('another tab');
  saveNoteDraftFields('both', { bodyHtml: '<p>mine</p>' }, { bodyHtml: '' });
  saveNoteDraftItems('typed in', [row(null, 'eggs', 'eggs')]);
  saveNoteDraftFields('just made', { title: 'mine' }, { title: '' });
  unmade('half', { openIn: PAGE });
  const old = '2026-12-01T10:00:00.000Z';
  const onServer = [
    note('both', {}, old),
    note('list', { type: 'list' }, old),
    note('typed in', { type: 'list' }, old),
  ];
  asked.mockReset();
  asked.mockImplementation(async (_: string, init?: { body: object }) =>
    init ? { ...note('any', {}), ...init.body } : onServer,
  );
  start(onServer);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(writes()).toEqual([]);

  open.clear();
  await takeOver('another tab', { wait: true });
  useTakeovers.setState({ count: 1 });
  await waitFor(() => expect(writes()).toHaveLength(3));
  expect(writes()).toEqual(
    expect.arrayContaining([
      ['PATCH /both', expect.objectContaining({ title: 'theirs' })],
      ['POST /list/items', expect.objectContaining({ id: 'bread' })],
      created('left'),
    ]),
  );
  expect(writes()).not.toContainEqual([
    'PATCH /both',
    expect.objectContaining({ bodyHtml: '<p>mine</p>' }),
  ]);
  expect(listUnmadeIds()).toEqual(['half']);
  expect(readNoteDraft('just made')).not.toBeNull();
});
