// @vitest-environment happy-dom
import { htmlToPlainText, LIMITS } from '@openkeep/shared';
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';
import { noteExtensions } from './tiptap.js';

const MAX = LIMITS.noteBodyTextMax;
let editor: Editor | null = null;
let heard: boolean[] = [];

function open(content: string): Editor {
  heard = [];
  editor = new Editor({
    extensions: noteExtensions('Note', undefined, { onFull: (full) => heard.push(full) }),
    content,
  });
  return editor;
}
const text = (ed: Editor) => htmlToPlainText(ed.getHTML());

afterEach(() => {
  editor?.destroy();
  editor = null;
});

describe('BodyLimit', () => {
  it('takes nothing more once the text is full, and says so', () => {
    const ed = open(`<p>${'a'.repeat(MAX - 1)}</p>`);
    ed.commands.focus('end');
    ed.commands.insertContent('b');
    expect(text(ed)).toBe(`${'a'.repeat(MAX - 1)}b`);
    expect(heard.at(-1)).toBe(true);
    ed.commands.insertContent('c');
    expect(text(ed)).toBe(`${'a'.repeat(MAX - 1)}b`);
    ed.commands.splitBlock();
    expect(ed.state.doc.childCount).toBe(1);
    ed.commands.deleteRange({ from: 1, to: 2 });
    expect(heard.at(-1)).toBe(false);
  });

  it('takes a paste as far as it fits, and leaves what was there alone', () => {
    const ed = open(`<p>start${'a'.repeat(MAX - 13)}end</p>`);
    ed.commands.setTextSelection(6);
    ed.commands.insertContent('0123456789');
    expect(text(ed)).toBe(`start01234${'a'.repeat(MAX - 13)}end`);
    expect(ed.state.selection.from).toBe(11);
  });

  it('cuts several lines at the exact character', () => {
    const ed = open(`<p>${'a'.repeat(MAX - 8)}</p>`);
    ed.commands.focus('end');
    ed.commands.insertContent('<p>bbb</p><p>ccc</p><p>ddd</p>');
    expect(text(ed)).toHaveLength(MAX);
    expect(text(ed)).toBe(`${'a'.repeat(MAX - 8)}\nbbb\nccc`);
  });

  it('never cuts what is undone or set from outside, and lets a longer text be shortened', () => {
    const ed = open('<p>short</p>');
    ed.commands.setContent(`<p>${'z'.repeat(MAX + 50)}</p>`, { emitUpdate: false });
    expect(text(ed)).toHaveLength(MAX + 50);
    ed.commands.setTextSelection(10);
    ed.commands.insertContent('y');
    expect(text(ed)).toHaveLength(MAX + 50);
    ed.commands.deleteRange({ from: 1, to: 31 });
    expect(text(ed)).toHaveLength(MAX + 20);
    ed.commands.undo();
    expect(text(ed)).toHaveLength(MAX + 50);
  });
});
