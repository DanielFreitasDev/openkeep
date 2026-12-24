// @vitest-environment happy-dom
import type { Label } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EditorContent, useEditor } from '@tiptap/react';
import { createInstance } from 'i18next';
import { act, useRef } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { labelsQuery } from '../../lib/labels-api.js';
import { noteExtensions } from '../../lib/tiptap.js';
import { CaretHelp } from './CaretHelp.js';
import { TitleField, type TitleHandle } from './TitleField.js';

const LABELS = ['Homework', 'Trips', 'Work'].map(
  (name, i) => ({ id: `l${i}`, name, parentId: null, position: `a${i}` }) as unknown as Label,
);
const onLabel = vi.fn();
const onCreateLabel = vi.fn();
const announce = vi.fn();

function Note({ body }: { body: string }) {
  const editor = useEditor({ extensions: noteExtensions('Note'), content: body });
  const list = useRef(null);
  const title = useRef<TitleHandle>(null);
  const links = { labels: LABELS.slice(1, 2), labelHref: (id: string) => `/#label/${id}` };
  return (
    <div data-testid="note">
      <TitleField
        handleRef={title}
        defaultValue=""
        label="Title"
        placeholder="Title"
        readOnly={false}
        links={links}
        className=""
        onChange={() => undefined}
        onLeave={() => undefined}
      />
      <EditorContent editor={editor} />
      <CaretHelp
        editor={editor}
        list={list}
        links={links}
        canEdit
        onLabel={onLabel}
        onCreateLabel={onCreateLabel}
        announce={announce}
      />
    </div>
  );
}

async function open(body = '<p></p>') {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ lng: 'en', resources, defaultNS: 'common' });
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(labelsQuery.queryKey, LABELS);
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <Note body={body} />
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

const title = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Title' });
/** What the browser does for a key that writes. */
function type(text: string) {
  for (const letter of text) {
    title().setRangeText(letter, title().selectionStart, title().selectionEnd, 'end');
    fireEvent.input(title());
  }
}
const key = (name: string, more = {}) =>
  fireEvent.keyDown(document.activeElement as Element, { key: name, ...more });
const rows = () => screen.queryAllByRole('option').map((o) => o.getAttribute('aria-label'));
const active = () =>
  screen.queryAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true')?.id;

beforeEach(() => {
  vi.useFakeTimers();
  document.execCommand = (_, __, text) => {
    title().setRangeText(text ?? '', title().selectionStart, title().selectionEnd, 'end');
    fireEvent.input(title());
    return true;
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('the # menu in the title', () => {
  it('opens on the #, filters while typing and closes on a space', async () => {
    await open();
    title().focus();
    type('to #');
    expect(rows()).toEqual(['Homework', 'Trips', 'Work']);
    expect(announce).toHaveBeenCalledWith('Opened label picker menu');
    type('wo');
    expect(rows()).toEqual(['Homework', 'Work', 'Create label wo']);
    type(' ');
    expect(rows()).toEqual([]);
  });

  it('starts on the best row, says so on the field, and Enter finishes the word', async () => {
    await open();
    title().focus();
    type('to #work');
    expect(title().getAttribute('aria-activedescendant')).toBe(active());
    expect(document.getElementById(active() ?? '')?.textContent).toBe('Work');
    expect(key('Enter')).toBe(false);
    expect(title().value).toBe('to #Work');
    expect(onLabel).toHaveBeenCalledWith('l2', true);
    expect(announce).toHaveBeenLastCalledWith('Label Work added.');
    expect(rows()).toEqual([]);
    expect(title().hasAttribute('aria-activedescendant')).toBe(false);
  });

  it('makes a label of the word, and Escape only closes the menu', async () => {
    await open();
    title().focus();
    type('#garden');
    const escaped = vi.fn();
    document.addEventListener('keydown', escaped);
    key('Escape');
    expect(rows()).toEqual([]);
    expect(escaped).not.toHaveBeenCalled();
    document.removeEventListener('keydown', escaped);
    type('s');
    expect(rows()).toEqual(['Create label gardens']);
    key('Tab');
    expect(onCreateLabel).toHaveBeenCalledWith('gardens');
    expect(title().value).toBe('#gardens');
  });
});

describe('the bubble of a link', () => {
  const move = (at: number) =>
    act(() => {
      title().setSelectionRange(at, at);
      document.dispatchEvent(new Event('selectionchange'));
    });

  it('shows while the caret is in a link; Tab goes through it once and comes back', async () => {
    await open();
    title().focus();
    type('see example.com now');
    act(() => vi.advanceTimersByTime(300));
    expect(screen.queryByText('Open link')).toBeNull();
    move(6);
    const link = screen.getByText('Open link');
    expect(link.getAttribute('href')).toBe('http://example.com');
    expect(announce).toHaveBeenLastCalledWith('Open link bubble shown');
    key('Tab');
    expect(document.activeElement).toBe(link);
    key('Tab');
    expect(document.activeElement).toBe(title());
    expect(title().selectionStart).toBe(6);
    // The next one is the browser's: on to what comes after the title.
    expect(key('Tab')).toBe(true);
    move(1);
    expect(screen.queryByText('Open link')).toBeNull();
  });

  it('takes a label off the note, and leaves its words', async () => {
    await open();
    title().focus();
    type('#Trips');
    key('Escape');
    move(3);
    expect(screen.getByText('Go to label').getAttribute('href')).toBe('/#label/l1');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onLabel).toHaveBeenCalledWith('l1', false);
    expect(title().value).toBe('#Trips');
    expect(screen.queryByText('Go to label')).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it('comes back on a click where Escape sent it away', async () => {
    await open();
    title().focus();
    type('example.com');
    act(() => vi.advanceTimersByTime(300));
    expect(screen.queryByText('Open link')).not.toBeNull();
    key('Escape');
    expect(screen.queryByText('Open link')).toBeNull();
    move(11);
    expect(screen.queryByText('Open link')).toBeNull();
    fireEvent.click(title());
    expect(screen.queryByText('Open link')).not.toBeNull();
  });
});
