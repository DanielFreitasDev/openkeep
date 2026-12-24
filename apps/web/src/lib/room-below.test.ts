// @vitest-environment happy-dom
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bodyReads } from './body-state.js';
import { NOTE_INPUT_RULES, noteExtensions } from './tiptap.js';

let editor: Editor;
/** What the note's editor saves on: an update whose own transaction changed the text. */
const onEdit = vi.fn();

function open(content: string) {
  const element = document.body.appendChild(document.createElement('div'));
  editor = new Editor({
    element,
    extensions: noteExtensions('Note'),
    content,
    enableInputRules: NOTE_INPUT_RULES,
    onUpdate: ({ transaction }) => {
      if (transaction.docChanged) onEdit();
    },
  });
  // The first transaction, which a click or the focus brings.
  editor.commands.setTextSelection(1);
}
afterEach(() => {
  editor.destroy();
  document.body.replaceChildren();
  onEdit.mockClear();
});

const TABLE = '<table><tbody><tr><td><p>a</p></td></tr></tbody></table>';

describe('a note that is only opened', () => {
  it.each([
    ['a heading', '<h1>Title</h1>'],
    ['a list', '<ul><li>one</li><li>two</li></ul>'],
    ['a quote', '<blockquote><p>said</p></blockquote>'],
  ])('ends where it ended, with %s last', (_name, html) => {
    open(html);
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.can().undo()).toBe(false);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it.each([
    ['a table', TABLE],
    ['code', '<pre><code>x</code></pre>'],
    ['a rule', '<p>a</p><hr>'],
  ])('has a line to write on under %s, and is still the same note', (_name, html) => {
    open(html);
    expect(editor.state.doc.lastChild?.type.name).toBe('paragraph');
    expect(editor.can().undo()).toBe(false);
    expect(onEdit).not.toHaveBeenCalled();
    expect(bodyReads(editor, html)).toBe(true);
    expect(bodyReads(editor, `${html}<p>more</p>`)).toBe(false);
  });
});

it('undoes what was written together with the line under it', () => {
  open('<p></p>');
  editor.commands.setCodeBlock();
  expect(editor.state.doc.childCount).toBe(2);
  editor.commands.undo();
  expect(editor.getHTML()).toBe('<p></p>');
});
