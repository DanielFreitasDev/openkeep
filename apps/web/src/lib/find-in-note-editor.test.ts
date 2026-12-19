// @vitest-environment happy-dom
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyFind, findMatchCount } from './find-in-note.js';
import { noteExtensions } from './tiptap.js';

/**
 * A search is not an edit: the autosave listens to `update`, and the undo
 * stack is what Ctrl+Z walks. Both must stay untouched while the find bar
 * moves the highlight around.
 */

let editor: Editor | null = null;

function makeEditor(content: string): Editor {
  editor = new Editor({
    extensions: noteExtensions('Note'),
    enableInputRules: false,
    enablePasteRules: false,
    content,
  });
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
});

describe('applyFind', () => {
  it('finds the matches without firing `update`', () => {
    const ed = makeEditor('<p>one two one</p><p>one</p>');
    const onUpdate = vi.fn();
    ed.on('update', onUpdate);

    applyFind(ed, 'one', 0);
    expect(findMatchCount(ed)).toBe(3);
    applyFind(ed, 'one', 2);
    applyFind(ed, 'two', 0);
    expect(findMatchCount(ed)).toBe(1);
    applyFind(ed, '', 0);
    expect(findMatchCount(ed)).toBe(0);

    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('adds nothing to the undo history', () => {
    const ed = makeEditor('<p>one two one</p>');
    expect(ed.can().undo()).toBe(false);
    applyFind(ed, 'one', 0);
    applyFind(ed, 'one', 1);
    expect(ed.can().undo()).toBe(false);
    expect(ed.getHTML()).toBe('<p>one two one</p>');
  });

  it('leaves Ctrl+Z on the last real edit, not on a search made after it', () => {
    const ed = makeEditor('<p>one</p>');
    ed.commands.insertContentAt(4, ' two');
    expect(ed.getText()).toBe('one two');
    applyFind(ed, 'two', 0);
    applyFind(ed, 'one', 0);
    ed.commands.undo();
    // One undo reverts the edit itself; had the searches been steps, the text
    // would still read "one two".
    expect(ed.getText()).toBe('one');
    expect(ed.can().undo()).toBe(false);
  });

  it('control: a real edit does fire `update` and does enter the history', () => {
    const ed = makeEditor('<p>one</p>');
    const onUpdate = vi.fn();
    ed.on('update', onUpdate);
    ed.commands.insertContentAt(4, ' two');
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(ed.can().undo()).toBe(true);
  });

  it('re-finds after an edit without treating the follow-up as one either', () => {
    const ed = makeEditor('<p>one</p>');
    applyFind(ed, 'one', 0);
    ed.commands.insertContentAt(4, ' one');
    expect(findMatchCount(ed)).toBe(2);
  });
});
