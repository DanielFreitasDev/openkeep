// @vitest-environment happy-dom
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bodyReads, focusBody, mergeBody, newBody, putBody } from './body-state.js';
import { noteExtensions } from './tiptap.js';

let editor: Editor;
const onUpdate = vi.fn();

function open(content: string) {
  const element = document.body.appendChild(document.createElement('div'));
  editor = new Editor({ element, extensions: noteExtensions('Note'), content, onUpdate });
}
afterEach(() => {
  editor.destroy();
  document.body.replaceChildren();
  onUpdate.mockClear();
});

describe('the text of a note, put aside and brought back', () => {
  it('comes back with its caret and with its own undo behind it', () => {
    open('<p>one</p>');
    editor.chain().setTextSelection(4).insertContent(' two').run();
    const kept = editor.state;
    const caret = editor.state.selection.from;

    newBody(editor, '<p>from a list</p>');
    expect(editor.getText()).toBe('from a list');
    // A new text: Ctrl+Z must not turn it into the one before.
    expect(editor.can().undo()).toBe(false);

    onUpdate.mockClear();
    putBody(editor, kept);
    expect(editor.getText()).toBe('one two');
    expect(editor.state.selection.from).toBe(caret);
    editor.commands.undo();
    expect(editor.getText()).toBe('one');
    editor.commands.redo();
    expect(editor.getText()).toBe('one two');
    // The undo and the redo are edits to save; bringing the text back is not.
    expect(onUpdate).toHaveBeenCalledTimes(2);
  });

  it('takes in what another device wrote as no step to undo, around the caret', () => {
    open('<p>eggs and milk</p>');
    editor.commands.setTextSelection(5); // after "eggs"
    mergeBody(editor, '<p>two eggs and milk</p>');
    expect(editor.getText()).toBe('two eggs and milk');
    expect(editor.can().undo()).toBe(false);
    expect(onUpdate).not.toHaveBeenCalled();
    editor.commands.insertContent('!');
    expect(editor.getText()).toBe('two eggs! and milk');

    // What was typed here is still behind Ctrl+Z, and only that.
    mergeBody(editor, '<p>two eggs! and milk, bread</p>');
    editor.commands.undo();
    expect(editor.getText()).toBe('two eggs and milk, bread');
    expect(editor.can().undo()).toBe(false);
  });

  it('finds the caret a place: before words put in there, and as far in when all changed', () => {
    open('<p>one two three</p>');
    editor.commands.setTextSelection(14);
    mergeBody(editor, '<p>one two three four</p>');
    expect(editor.state.selection.from).toBe(14);
    editor.commands.setTextSelection(6);
    mergeBody(editor, '<p>uno dos tres</p>');
    expect(editor.state.selection.from).toBe(6);
    mergeBody(editor, '<p>1 2</p>');
    expect(editor.state.selection.from).toBe(4);
    // At the end of what changed is still at its end.
    mergeBody(editor, '<p>uno dos tres</p>');
    expect(editor.state.selection.from).toBe(13);
  });

  it.each([
    ['<p>aa</p>', '<p>aaa</p>'],
    ['<p>aaa</p>', '<p>aa</p>'],
    ['<p>a</p><p>a</p>', '<p>a</p>'],
    ['<p>a</p>', '<p>a</p><p>a</p>'],
    ['<p>a</p>', ''],
    ['', '<ul><li>a</li></ul>'],
    ['<p>a</p>', '<pre><code>a</code></pre>'],
    ['<p>one <strong>two</strong></p>', '<p>one two</p>'],
  ])('turns %s into %s', (from, to) => {
    open(from);
    mergeBody(editor, to);
    expect(bodyReads(editor, to)).toBe(true);
    expect(editor.can().undo()).toBe(false);
  });

  it('takes the focus at once, at either end', () => {
    open('<p>one</p><p>two</p>');
    focusBody(editor, 'end');
    expect(document.activeElement).toBe(editor.view.dom);
    expect(editor.state.selection.from).toBe(9);
    focusBody(editor, 'start');
    expect(editor.state.selection.from).toBe(1);
  });

  it('is told from another by what it says, not by how its html is written', () => {
    open('<ul><li>one</li><li>two</li></ul>');
    expect(bodyReads(editor, '<ul><li>one</li><li>two</li></ul>')).toBe(true);
    expect(bodyReads(editor, '<ul><li><p>one</p></li><li><p>two</p></li></ul>')).toBe(true);
    expect(bodyReads(editor, '<ul><li>one</li></ul>')).toBe(false);
    expect(bodyReads(editor, '<p>one</p><p>two</p>')).toBe(false);
    newBody(editor, '');
    expect(bodyReads(editor, '')).toBe(true);
    expect(bodyReads(editor, '<p></p>')).toBe(true);
  });

  it('keeps a space typed at the end of a line, which html read as a document loses', () => {
    open('<p>see </p>');
    editor.commands.insertContentAt(4, ' ');
    expect(editor.getHTML()).toBe('<p>see </p>');
    expect(bodyReads(editor, '<p>see </p>')).toBe(true);
  });
});
