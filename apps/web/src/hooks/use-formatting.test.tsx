// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { useRef } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, describe, expect, it } from 'vitest';
import { FormatOptionsButton } from '../components/notes/FormatBar.js';
import { resources } from '../i18n/index.js';
import { useFormatting } from './use-formatting.js';

function Note({ active }: { active: boolean }) {
  const noteRef = useRef<HTMLDivElement>(null);
  const formatting = useFormatting(noteRef, 'body', active);
  return (
    <>
      <div ref={noteRef}>
        <textarea aria-label="Title" />
        <p>ground</p>
        <div className="note-editor">
          <div contentEditable suppressContentEditableWarning>
            words
          </div>
        </div>
        <div contentEditable suppressContentEditableWarning>
          milk
        </div>
        <div data-note-toolbar="">
          {formatting.open && (
            <div role="toolbar">
              <button type="button">Bold</button>
              <input aria-label="Address" />
            </div>
          )}
          <FormatOptionsButton formatting={formatting} gap="" />
          <button type="button">Background</button>
        </div>
      </div>
      <button type="button" onClick={() => formatting.restart(null)}>
        Collaborator
      </button>
      <output>{`${formatting.target}, ${formatting.open ? 'open' : 'closed'}`}</output>
    </>
  );
}

const start = async (active = true) => {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ resources, lng: 'en', defaultNS: 'common' });
  render(
    <I18nextProvider i18n={i18n}>
      <Note active={active} />
    </I18nextProvider>,
  );
};
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const options = () => button('Formatting options');
const state = () => screen.getByRole('status').textContent;
/** Puts the caret in some words, as a press on them does. */
const caretIn = (words: string) =>
  act(() => {
    document.getSelection()?.collapse(screen.getByText(words).firstChild, 2);
    document.dispatchEvent(new Event('selectionchange'));
  });
/** A press with the mouse; the keyboard's comes without a count. */
const press = (el: HTMLElement) => fireEvent.click(el, { detail: 1 });

describe('the formatting bar', () => {
  afterEach(cleanup);

  it('goes by where the caret is, and closes as it leaves the text', async () => {
    await start();
    expect(state()).toBe('body, closed');
    caretIn('words');
    press(options());
    expect(state()).toBe('body, open');
    caretIn('milk');
    expect(state()).toBe('items, open');
    // The focus has no say in it: the caret is still among the words.
    act(() => button('Background').focus());
    expect(state()).toBe('items, open');
    caretIn('ground');
    expect(state()).toBe('null, closed');
    expect(options().disabled).toBe(true);
    // It does not come back by itself.
    caretIn('words');
    expect(state()).toBe('body, closed');
    expect(options().disabled).toBe(false);
  });

  it('closes for a field that takes the focus and leaves the selection where it was', async () => {
    await start();
    caretIn('words');
    press(options());
    // The address of a link is typed into the bar itself.
    act(() => screen.getByRole('textbox', { name: 'Address' }).focus());
    expect(state()).toBe('body, open');
    act(() => screen.getByRole('textbox', { name: 'Title' }).focus());
    expect(state()).toBe('null, closed');
  });

  it('lets go of the words when Tab leaves them, unless a menu took the key', async () => {
    await start();
    caretIn('words');
    const text = screen.getByText('words');
    const takeKey = (e: Event) => e.preventDefault();
    text.addEventListener('keydown', takeKey);
    fireEvent.keyDown(text, { key: 'Tab' });
    expect(document.getSelection()?.rangeCount).toBe(1);
    text.removeEventListener('keydown', takeKey);
    fireEvent.keyDown(options(), { key: 'Tab' });
    fireEvent.keyDown(text, { key: 'Tab', altKey: true });
    expect(document.getSelection()?.rangeCount).toBe(1);
    fireEvent.keyDown(text, { key: 'Tab', shiftKey: true });
    expect(document.getSelection()?.rangeCount).toBe(0);
  });

  it('goes off within the Tab key itself, before the focus moves on', async () => {
    await start();
    caretIn('words');
    expect(options().disabled).toBe(false);
    // A browser reports the change of selection later than the key.
    const late = (e: Event) => e.stopImmediatePropagation();
    window.addEventListener('selectionchange', late, true);
    fireEvent.keyDown(screen.getByText('words'), { key: 'Tab' });
    window.removeEventListener('selectionchange', late, true);
    expect(options().disabled).toBe(true);
  });

  it('takes the focus when the keyboard brings it up, not when the mouse does', async () => {
    await start();
    caretIn('words');
    act(() => options().focus());
    press(options());
    expect(document.activeElement).toBe(options());
    fireEvent.click(options());
    expect(state()).toBe('body, closed');
    fireEvent.click(options());
    expect(document.activeElement).toBe(button('Bold'));
  });

  it('stays as it is while the note shows its people', async () => {
    await start(false);
    caretIn('ground');
    expect(state()).toBe('body, closed');
    press(button('Collaborator'));
    expect(state()).toBe('null, closed');
  });
});
