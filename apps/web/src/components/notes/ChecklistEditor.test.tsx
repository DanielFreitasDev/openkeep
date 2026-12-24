// @vitest-environment happy-dom
import { LIMITS, type NoteItem, positionsBetween, type UserSettings } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { createRef } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { markRefusedRow, readNoteDraft, saveNoteDraftItems } from '../../lib/drafts.js';
import type { HistoryItem } from '../../lib/field-history.js';
import { setItemSelection } from '../../lib/item-dom.js';
import { settingsQuery } from '../../lib/queries.js';
import { ChecklistEditor, type ChecklistHandle } from './ChecklistEditor.js';

// A list of a thousand fields takes seconds to draw here, and a dozen are as full.
vi.mock('@openkeep/shared', async (importOriginal) => {
  const shared = await importOriginal<typeof import('@openkeep/shared')>();
  return { ...shared, LIMITS: { ...shared.LIMITS, itemsPerNoteMax: 12 } };
});

const handle = createRef<ChecklistHandle>();
const onStep = vi.fn();
const announce = vi.fn();
const limits = { text: vi.fn(), items: vi.fn() };

/** `'bread', '>rye', '*milk'`: `>` for a sub-item, `*` for a ticked one. */
function itemsOf(words: readonly string[]): HistoryItem[] {
  const positions = positionsBetween(null, null, words.length);
  return words.map((word, i) => ({
    key: `k${i}`,
    text: word.replace(/^[>*]+/, ''),
    html: '',
    checked: /^>?\*/.test(word),
    indent: word.startsWith('>') ? 1 : 0,
    position: positions[i]!,
  }));
}

/** The same as items of a note, which go by their text here. */
const noteItems = (...words: string[]): NoteItem[] =>
  itemsOf(words).map(({ key: _key, ...item }) => ({ id: item.text, ...item }));

async function open(
  words: readonly string[],
  { extras = false, ...note }: { extras?: boolean; noteId?: string; items?: NoteItem[] } = {},
) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ lng: 'en', resources, defaultNS: 'common' });
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(settingsQuery.queryKey, { openkeepExtras: extras } as UserSettings);
  const editor = (more: Partial<typeof note> = {}) => (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <ChecklistEditor
          noteId={null}
          items={itemsOf(words)}
          {...note}
          {...more}
          readOnly={false}
          moveCheckedToBottom
          addItemsToBottom
          collapsed={false}
          onCollapse={() => undefined}
          handleRef={handle}
          onStep={onStep}
          announce={announce}
          limits={limits}
          labels={[]}
        />
      </QueryClientProvider>
    </I18nextProvider>
  );
  const { rerender, ...rest } = render(editor());
  return { ...rest, follow: (items: NoteItem[]) => rerender(editor({ items })) };
}

const field = (text: string) =>
  screen
    .getAllByRole('textbox')
    .find((el) => el.textContent === text && !el.ariaDisabled) as HTMLDivElement;
/** The items on screen, in the notation of `itemsOf`. */
const shown = () =>
  screen
    .getAllByRole('textbox')
    .filter((el) => el.getAttribute('aria-disabled') !== 'true')
    .map((el) => {
      const row = el.closest('[data-indent]') as HTMLElement;
      const ticked = within(row).getByRole('checkbox').getAttribute('aria-checked') === 'true';
      return `${row.dataset.indent === '1' ? '>' : ''}${ticked ? '*' : ''}${el.textContent}`;
    });
function caret(text: string, start: number, end = start) {
  const el = field(text);
  act(() => el.focus());
  setItemSelection(el, start, end);
  return el;
}
const paste = (el: HTMLElement, text: string) =>
  fireEvent.paste(el, { clipboardData: { getData: () => text } });
const enter = (el: HTMLElement) =>
  fireEvent(
    el,
    new InputEvent('beforeinput', {
      inputType: 'insertParagraph',
      bubbles: true,
      cancelable: true,
    }),
  );
const focused = () => document.activeElement?.textContent;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
});

describe('the list of a note being written', () => {
  it('breaks an item at the caret, by Enter or by a paste of several lines, in one step', async () => {
    await open(['bread', 'milk']);
    enter(caret('bread', 3));
    expect(shown()).toEqual(['bre', 'ad', 'milk']);
    expect(focused()).toBe('ad');

    onStep.mockClear();
    paste(caret('milk', 1), 'X\n\n- Y');
    expect(shown()).toEqual(['bre', 'ad', 'mX', '', '- Yilk']);
    expect(focused()).toBe('- Yilk');
    expect(onStep).toHaveBeenCalledTimes(1);
  });

  it('makes the first sub-item of Enter at the end of an item that has some', async () => {
    await open(['bread', '>rye', 'milk']);
    enter(caret('bread', 5));
    expect(shown()).toEqual(['bread', '>', '>rye', 'milk']);
  });

  it('takes a sub-item away with its parent, and the caret to the next item', async () => {
    await open(['bread', '>rye', 'milk']);
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    expect(shown()).toEqual(['milk']);
    expect(focused()).toBe('milk');
  });

  it('leaves an item by the arrows at its ends, and by Tab only without the extras', async () => {
    await open(['bread', 'milk']);
    fireEvent.keyDown(caret('bread', 5), { key: 'ArrowDown' });
    expect(focused()).toBe('milk');
    fireEvent.keyDown(field('milk'), { key: 'ArrowLeft' });
    expect(focused()).toBe('bread');
    // Not prevented: the browser goes on to the next control.
    expect(fireEvent.keyDown(caret('milk', 0), { key: 'Tab' })).toBe(true);
    expect(shown()).toEqual(['bread', 'milk']);
    fireEvent.keyDown(field('milk'), { key: ']', ctrlKey: true });
    expect(shown()).toEqual(['bread', '>milk']);
    cleanup();

    await open(['bread', 'milk'], { extras: true });
    expect(fireEvent.keyDown(caret('milk', 0), { key: 'Tab' })).toBe(false);
    expect(shown()).toEqual(['bread', '>milk']);
  });

  it('gives a completed item’s words to the one being typed, and its row with them', async () => {
    await open(['mi', 'bread', '*milk']);
    caret('mi', 2);
    expect(handle.current?.completed().map((r) => r.text)).toEqual(['milk']);
    act(() => handle.current?.takeCompleted('k2'));
    expect(shown()).toEqual(['milk ', 'bread']);
    expect(focused()).toBe('milk ');
  });
});

describe('a list that is running out of room', () => {
  const FULL = LIMITS.itemTextMax;

  it('keeps an item at its limit: what does not fit goes from before the caret', async () => {
    await open([`${'a'.repeat(FULL - 2)}Z`]);
    const el = field(`${'a'.repeat(FULL - 2)}Z`);
    act(() => el.focus());
    el.textContent = `${'a'.repeat(FULL - 2)}12345Z`;
    setItemSelection(el, FULL + 3, FULL + 3);
    fireEvent.input(el);
    expect(el.textContent).toBe(`${'a'.repeat(FULL - 2)}1Z`);
    expect(limits.text).toHaveBeenLastCalledWith(true);
  });

  it('does not join two items that would make one too long', async () => {
    await open(['a'.repeat(600), 'b'.repeat(401)]);
    fireEvent.keyDown(caret('b'.repeat(401), 0), { key: 'Backspace' });
    expect(shown()).toHaveLength(2);
    expect(onStep).not.toHaveBeenCalled();
  });

  it('takes the pasted lines there is room for, then no more items', async () => {
    const words = Array.from({ length: LIMITS.itemsPerNoteMax - 1 }, (_, i) => `i${i}`);
    await open(words);
    paste(caret('i10', 3), 'x\ny\nz');
    const now = shown();
    expect(now).toHaveLength(LIMITS.itemsPerNoteMax);
    expect(now.slice(-2)).toEqual(['i10x', 'y']);
    expect(limits.items).toHaveBeenLastCalledWith(LIMITS.itemsPerNoteMax, false);
    expect(screen.queryByRole('button', { name: 'Add list item' })).toBeNull();

    onStep.mockClear();
    enter(caret('i5', 2));
    expect(handle.current?.appendItems(['one more'])).toBe(false);
    expect(onStep).not.toHaveBeenCalled();
  });

  it('takes grabbed lines all or not at all, and leaves no notice when it goes', async () => {
    const { unmount } = await open(['bread']);
    expect(handle.current?.appendItems(['x', 'y'.repeat(FULL + 1)])).toBe(false);
    expect(shown()).toEqual(['bread']);
    act(() => {
      expect(handle.current?.appendItems(['x', 'y'])).toBe(true);
    });
    expect(shown()).toEqual(['bread', 'x', 'y']);
    unmount();
    expect(limits.items).toHaveBeenLastCalledWith(0, false);
    expect(limits.text).toHaveBeenLastCalledWith(false);
  });
});

describe('a list the server refused something of', () => {
  const noteId = 'n';
  const mirror = () => readNoteDraft(noteId)?.items;
  const left = (...items: NoteItem[]) =>
    saveNoteDraftItems(
      noteId,
      items.map((item) => ({ ...item, key: item.id })),
    );

  it.each([
    ['still has it on the board', noteItems('milk', 'bread')],
    ['was fetched again without it', noteItems('milk')],
  ])('keeps a new item it would not make, when the list %s', async (_, items) => {
    left(...noteItems('milk', 'bread'));
    markRefusedRow(noteId, 'bread', { unmade: true });
    const { follow } = await open([], { noteId, items });
    expect(shown()).toEqual(['milk', 'bread']);
    fireEvent.click(screen.getAllByRole('checkbox')[0]!);
    expect(mirror()?.rows.map((r) => [r.key, r.id, r.checked])).toEqual([
      ['milk', 'milk', true],
      ['bread', null, false],
    ]);
    expect(mirror()?.refused).toEqual(['bread']);
    follow(noteItems('*milk', 'eggs'));
    expect(shown().sort()).toEqual(['*milk', 'bread', 'eggs']);
    // Deleted, it is not owed any more.
    fireEvent.click(within(field('bread').closest('[data-indent]')!).getByLabelText('Delete'));
    expect(mirror()?.refused).toBeUndefined();
  });

  it('keeps one refused while the list is open, too', async () => {
    left(...noteItems('milk', 'bread'));
    const { follow } = await open([], { noteId, items: noteItems('milk', 'bread') });
    markRefusedRow(noteId, 'bread', { unmade: true });
    follow(noteItems('milk'));
    expect(shown()).toEqual(['milk', 'bread']);
  });

  it('shows the words it would not take, not the ones it still has', async () => {
    const [milk, bread] = noteItems('milk', 'bread') as [NoteItem, NoteItem];
    left({ ...milk, text: 'oat milk' }, bread);
    markRefusedRow(noteId, 'milk');
    const { follow } = await open([], { noteId, items: [milk, bread] });
    expect(shown()).toEqual(['oat milk', 'bread']);
    follow([milk, { ...bread, text: 'rye bread' }]);
    expect(shown()).toEqual(['oat milk', 'rye bread']);
  });
});
