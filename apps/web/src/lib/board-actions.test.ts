// @vitest-environment happy-dom
import type { FullNote } from '@openkeep/shared';
import { comparePositions } from '@openkeep/shared';
import { onlineManager, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { useAnnouncerStore } from '../stores/announcer.js';
import { clearBoardHistory, walkBoardHistory } from '../stores/board-history.js';
import { useSelectionStore } from '../stores/selection.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useUiStore } from '../stores/ui.js';
import { type BoardActions, boardActions } from './board-actions.js';
import { registerNoteMutationDefaults } from './note-mutation-defaults.js';
import { notesQuery } from './notes-api.js';

vi.mock('./notes-api.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./notes-api.js')>()),
  copyNote: vi.fn(),
}));
const { copyNote } = await import('./notes-api.js');

const note = (id: string, position: string, over: Partial<FullNote> = {}): FullNote => ({
  id,
  type: 'text',
  title: id,
  bodyHtml: '',
  hasLinks: false,
  items: [],
  labelIds: [],
  attachments: [],
  reminder: null,
  collaborators: [],
  role: 'owner',
  pinned: false,
  archived: false,
  isTemplate: false,
  locked: false,
  color: 'default',
  background: 'none',
  position,
  trashedAt: null,
  createdAt: '2026-12-22T00:00:00.000Z',
  updatedAt: '2026-12-22T00:00:00.000Z',
  ...over,
});
const person = (role: 'owner' | 'editor') => ({ userId: role, name: role, email: '', role });
const shared: Partial<FullNote> = {
  collaborators: [person('owner'), person('editor')] as FullNote['collaborators'],
};

/**
 * What is done to whole notes (MATRIX BOARD-01; Keep's script and board,
 * 2026-12-22), on the board of this device: the page is offline, so every
 * write shows at once and waits.
 */
describe('board actions', () => {
  let qc: QueryClient;
  let board: BoardActions;

  const start = (...notes: FullNote[]) => qc.setQueryData(notesQuery.queryKey, notes);
  const notes = () => [...(qc.getQueryData(notesQuery.queryKey) ?? [])].sort(comparePositions);
  const get = (...ids: string[]) => ids.map((id) => notes().find((n) => n.id === id)!);
  /** The notes a view shows, from the top: `p` pinned, `x` archived, `t` in the trash. */
  const shown = () =>
    notes()
      .map((n) => `${n.id}${n.pinned ? 'p' : ''}${n.archived ? 'x' : ''}${n.trashedAt ? 't' : ''}`)
      .join(' ');
  const snack = () => useSnackbarStore.getState().current?.message;
  const said = () => useAnnouncerStore.getState().current?.text;
  /** `writeNote` applies a write a microtask after it is asked for. */
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  const undo = async () => {
    useSnackbarStore.getState().act();
    await settled();
  };

  beforeAll(() => initI18n('en'));
  beforeEach(() => {
    onlineManager.setOnline(false);
    qc = new QueryClient();
    registerNoteMutationDefaults(qc);
    board = boardActions(qc);
    clearBoardHistory();
    useSnackbarStore.setState({ current: null });
    useAnnouncerStore.setState({ current: null });
    useUiStore.setState({ deletePrompt: null });
    useSelectionStore.getState().selectMany(['a', 'c']);
  });
  afterEach(() => {
    qc.clear();
    onlineManager.setOnline(true);
  });

  it('puts what changes on top, in the order it was picked, and Undo gives every place back', async () => {
    start(note('a', 'a1'), note('b', 'a2'), note('c', 'a3'), note('d', 'a4', { pinned: true }));
    board.archive(get('a', 'c', 'd'));
    await settled();
    expect(shown()).toBe('dx cx ax b');
    expect(snack()).toBe('Notes unpinned and archived');
    expect(useSelectionStore.getState().selected.size).toBe(0);

    await undo();
    expect(shown()).toBe('a b c dp');
    expect(notes().map((n) => n.position)).toEqual(['a1', 'a2', 'a3', 'a4']);
    walkBoardHistory('redo');
    await settled();
    expect(shown()).toBe('dx cx ax b');
  });

  it('leaves alone the notes that are there already, and does nothing when all are', async () => {
    start(note('a', 'a1', { archived: true }), note('b', 'a2'), note('c', 'a3'));
    board.archive(get('a', 'c'));
    await settled();
    expect(shown()).toBe('cx ax b');
    expect(snack()).toBe('Notes archived');

    useSnackbarStore.setState({ current: null });
    useSelectionStore.getState().selectMany(['a']);
    board.archive(get('a', 'c'));
    board.unarchive(get('b'));
    board.restore(get('b'));
    await settled();
    expect(shown()).toBe('cx ax b');
    expect(snack()).toBeUndefined();
    expect(useSelectionStore.getState().selected.size).toBe(1);
  });

  it.each<[string, Partial<FullNote>[], string]>([
    ['one note', [{}], 'Note archived'],
    ['several', [{}, {}], '2 notes archived'],
    ['a pinned one', [{ pinned: true }], 'Note unpinned and archived'],
    ['pinned ones', [{ pinned: true }, { pinned: true }], '2 notes unpinned and archived'],
  ])('says what archiving did to %s', (_which, kinds, message) => {
    start(...kinds.map((over, i) => note(`n${i}`, `a${i}`, over)));
    board.archive(notes());
    expect(snack()).toBe(message);
  });

  it('only says aloud that notes were pinned, and offers Undo when they leave the archive for it', async () => {
    start(note('a', 'a1'), note('b', 'a2', { pinned: true }), note('c', 'a3', { archived: true }));
    board.togglePin(get('a'));
    await settled();
    expect([said(), snack()]).toEqual(['Note pinned', undefined]);
    board.togglePin(get('a', 'b'));
    await settled();
    expect(said()).toBe('2 notes unpinned');
    expect(shown()).toBe('b a cx');
    board.togglePin(get('b', 'c'));
    await settled();
    expect(shown()).toBe('cp bp a');
    expect(snack()).toBe('Notes unarchived and pinned');
    await undo();
    expect(shown()).toBe('b a cx');
  });

  it('gives a deleted note back its pin and its place', async () => {
    start(note('a', 'a1'), note('b', 'a2', { pinned: true }));
    board.remove(get('b'));
    await settled();
    expect(shown()).toBe('a bt');
    expect(snack()).toBe('Note unpinned and trashed');
    await undo();
    expect(shown()).toBe('a bp');
  });

  it('asks before notes that others are on go, and they go without a word', async () => {
    start(note('a', 'a1'), note('b', 'a2', shared));
    board.remove(get('a', 'b'));
    await settled();
    expect(useUiStore.getState().deletePrompt).toEqual(['a', 'b']);
    expect(shown()).toBe('a b');

    board.trash(get('b'));
    await settled();
    expect(shown()).toBe('a bt');
    expect(snack()).toBeUndefined();
  });

  it('puts restored notes on top and takes them back to the trash', async () => {
    const trashedAt = '2026-12-22T00:00:00.000Z';
    start(note('a', 'a1'), note('b', 'a2', { trashedAt }), note('c', 'a3', { trashedAt }));
    board.restore(get('b', 'c'));
    await settled();
    expect(shown()).toBe('c b a');
    expect(snack()).toBe('2 notes restored');
    await undo();
    expect(shown()).toBe('ct bt a');
  });

  it('takes a label off again with Ctrl+Z alone', async () => {
    start(note('a', 'a1'));
    board.label(['a'], 'errands', true);
    await settled();
    expect(get('a')[0]?.labelIds).toEqual(['errands']);
    expect(snack()).toBeUndefined();
    walkBoardHistory('undo');
    await settled();
    expect(get('a')[0]?.labelIds).toEqual([]);
  });

  it('copies from the last note to the first, and Undo leaves no trace of the copies', async () => {
    start(note('a', 'a1'), note('b', 'a2'));
    const made: string[] = [];
    vi.mocked(copyNote).mockImplementation(async (id) => {
      made.push(id);
      return note(`${id}2`, `Z${9 - made.length}`);
    });
    onlineManager.setOnline(true);
    await board.copy(get('a', 'b'));
    onlineManager.setOnline(false);
    expect(made).toEqual(['b', 'a']);
    expect(shown()).toBe('a2 b2 a b');
    expect(snack()).toBe('2 notes created');
    expect(useSelectionStore.getState().selected.size).toBe(2);
    await undo();
    expect(shown()).toBe('a b');
  });

  it('makes no copy twice when a request gets lost, and Undo takes away those of a failure', async () => {
    start(note('a', 'a1'), note('b', 'a2'));
    qc.setDefaultOptions({ mutations: { retry: 1, retryDelay: 0 } });
    const asked: string[] = [];
    let lost = 1;
    vi.mocked(copyNote).mockImplementation(async (id) => {
      asked.push(id);
      if (id === 'a' && lost-- > 0) throw new TypeError('Failed to fetch');
      return note(`${id}2`, `Z${9 - asked.length}`);
    });
    onlineManager.setOnline(true);
    await board.copy(get('a', 'b'));
    expect(asked).toEqual(['b', 'a', 'a']);
    expect(shown()).toBe('a2 b2 a b');

    start(note('a', 'a1'), note('b', 'a2'));
    lost = 2;
    await board.copy(get('a', 'b'));
    expect(shown()).toBe('b2 a b');
    expect(snack()).toContain('could not be saved');
    onlineManager.setOnline(false);
    await undo();
    expect(shown()).toBe('a b');
  });

  it('takes notes out of a "Things" category for good, without a word', async () => {
    start(
      note('trip', 'a', { title: 'Viagem', bodyHtml: '<p>hotel e museu</p>' }),
      note('market', 'b', { title: 'Feira', bodyHtml: '<p>pizza</p>' }),
    );
    board.takeOutOf('TRAVEL', get('trip', 'market'));
    await settled();
    expect(get('trip', 'market').map((n) => n.hiddenThings)).toEqual([['TRAVEL'], undefined]);
    board.takeOutOf('PLACES', get('trip'));
    board.takeOutOf('TRAVEL', get('trip'));
    await settled();
    expect(get('trip')[0]?.hiddenThings).toEqual(['TRAVEL', 'PLACES']);
    expect([snack(), said()]).toEqual([undefined, undefined]);
  });
});
