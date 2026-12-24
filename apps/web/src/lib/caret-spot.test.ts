// @vitest-environment happy-dom
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';
import { caretSpot, sameSpot } from './caret-spot.js';
import { setItemSelection } from './item-dom.js';
import { noteExtensions } from './tiptap.js';

let editor: Editor | null = null;

function board(body = '<p>one</p><p>two #trips</p><pre><code>#no</code></pre>') {
  document.body.innerHTML = `
    <div id="note">
      <div><div>Title</div><textarea data-note-title="">My title</textarea></div>
      <div id="body"></div>
      <div class="list-item-text" contenteditable="true">milk <b>and</b> bread</div>
      <textarea id="other">x</textarea>
    </div>
    <textarea data-note-title="" id="outside">y</textarea>`;
  editor = new Editor({
    element: document.querySelector<HTMLElement>('#body'),
    extensions: noteExtensions('Note'),
    content: body,
  });
  return document.querySelector<HTMLElement>('#note') as HTMLElement;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
});

const field = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector) as T;

describe('caretSpot', () => {
  it('reads the caret in the title', () => {
    const root = board();
    const title = field<HTMLTextAreaElement>('#note textarea[data-note-title]');
    title.focus();
    title.setSelectionRange(3, 3);
    expect(caretSpot(root, editor)).toMatchObject({
      kind: 'title',
      field: title,
      text: 'My title',
      start: 0,
      at: 3,
    });
    title.setSelectionRange(0, 3);
    expect(caretSpot(root, editor)).toBeNull();
  });

  it('reads the caret in an item, over its formats', () => {
    const root = board();
    const item = field('.list-item-text');
    item.focus();
    setItemSelection(item, 7);
    expect(caretSpot(root, editor)).toMatchObject({ kind: 'item', text: 'milk and bread', at: 7 });
    setItemSelection(item, 2, 7);
    expect(caretSpot(root, editor)).toBeNull();
  });

  it('reads the paragraph the caret is in, and the links in it', () => {
    const root = board();
    editor?.view.dom.focus();
    editor?.commands.setTextSelection(10);
    const spot = caretSpot(root, editor);
    expect(spot).toMatchObject({ kind: 'body', text: 'two #trips', start: 6, at: 4 });
    expect(spot?.links([{ id: 'l1', name: 'Trips' }])).toMatchObject([
      { from: 4, to: 10, target: 'l1', kind: 'label' },
    ]);
    spot?.write(4, 10, '#work');
    expect(editor?.getText()).toContain('two #work');
  });

  it('is none in code, in another field, or outside', () => {
    const root = board();
    editor?.view.dom.focus();
    editor?.commands.setTextSelection(19);
    expect(editor?.state.selection.$head.parent.type.name).toBe('codeBlock');
    expect(caretSpot(root, editor)).toBeNull();
    field('#other').focus();
    expect(caretSpot(root, editor)).toBeNull();
    field('#outside').focus();
    expect(caretSpot(root, editor)).toBeNull();
  });
});

describe('sameSpot', () => {
  it('tells the caret did not move', () => {
    const root = board();
    editor?.view.dom.focus();
    editor?.commands.setTextSelection(2);
    const before = caretSpot(root, editor);
    expect(sameSpot(before, caretSpot(root, editor))).toBe(true);
    editor?.commands.setTextSelection(3);
    expect(sameSpot(before, caretSpot(root, editor))).toBe(false);
    expect(sameSpot(null, before)).toBe(false);
    expect(sameSpot(null, null)).toBe(true);
  });
});
