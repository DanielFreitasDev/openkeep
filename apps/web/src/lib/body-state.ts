import { EditorState, Selection, TextSelection } from '@tiptap/pm/state';
import { createDocument, type Editor } from '@tiptap/react';
import { withRoomBelow } from './room-below.js';

/**
 * The text of a note as one piece: its words, its caret and its own undo. A
 * conversion to a list puts it aside whole, so Ctrl+Z gives back the very text
 * that was there, with everything typed into it still behind the next Ctrl+Z.
 */

/** Shows a text put aside before. */
export function putBody(editor: Editor, body: EditorState) {
  editor.view.updateState(body.reconfigure({ plugins: editor.state.plugins }));
  // What follows the editor (the buttons, the links) hears of it as a transaction.
  editor.view.dispatch(
    editor.state.tr.setMeta('addToHistory', false).setMeta('preventUpdate', true),
  );
}

/** A new text, with nothing behind it to undo. */
export function newBody(editor: Editor, html: string) {
  editor.commands.setContent(html, { emitUpdate: false });
  putBody(
    editor,
    EditorState.create({ doc: editor.state.doc, plugins: [...editor.state.plugins] }),
  );
}

/**
 * What another device made of the text, brought into the one on screen: only
 * the stretch that differs changes, the caret stays among its words, and it is
 * no step of this session's undo. Ctrl+Z takes back what was typed here.
 */
export function mergeBody(editor: Editor, html: string) {
  const { doc, tr, selection } = editor.state;
  const next = withRoomBelow(createDocument(html, editor.schema));
  const start = doc.content.findDiffStart(next.content);
  const end = doc.content.findDiffEnd(next.content);
  if (start === null || end === null) return;
  // "aa" against "aaa" differs from its end on, seen from the start, and before
  // its start, seen from the end.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  const until = end.a + overlap;
  tr.replace(start, until, next.slice(start, end.b + overlap));
  if (selection instanceof TextSelection) {
    // Words put in at the caret go after it. In the middle of what changed it
    // has none of its own to stay with, and stays as far into the text.
    const at = (pos: number) =>
      tr.doc.resolve(
        pos > start && pos < until ? Math.min(pos, tr.doc.content.size) : tr.mapping.map(pos, -1),
      );
    tr.setSelection(TextSelection.between(at(selection.anchor), at(selection.head)));
  }
  editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta('preventUpdate', true));
}

/**
 * The caret at one end of the text, right now. TipTap's own `focus` waits for
 * a frame, and what is typed in it is lost.
 */
export function focusBody(editor: Editor, at: 'start' | 'end') {
  const { state, view } = editor;
  const selection = at === 'start' ? Selection.atStart(state.doc) : Selection.atEnd(state.doc);
  view.focus();
  view.dispatch(state.tr.setSelection(selection).scrollIntoView());
  if (!import.meta.env.DEV) return;
  // In development React mounts a new field twice (StrictMode), and the second
  // time takes the focus off it; the dialog or the menu around it picks that up,
  // a frame later. The field takes it back after them, unless another field has
  // been given it meanwhile.
  const again = () => {
    const taken = document.activeElement?.matches('input, textarea, [contenteditable="true"]');
    if (!taken && !editor.isDestroyed) view.focus();
  };
  const lost = (e: FocusEvent) => {
    // A click elsewhere is somebody's: the focus it moves is not lost.
    if (e.relatedTarget === null) requestAnimationFrame(() => requestAnimationFrame(again));
  };
  view.dom.addEventListener('focusout', lost, { once: true });
  setTimeout(() => view.dom.removeEventListener('focusout', lost));
}

/**
 * Whether the text on screen is this one, however each of the two is written.
 * The very same html comes first: read as a document it would lose a space at
 * the end of a line, one that has just been typed.
 */
export function bodyReads(editor: Editor, html: string): boolean {
  if (editor.getHTML() === html) return true;
  return withRoomBelow(createDocument(html, editor.schema)).eq(withRoomBelow(editor.state.doc));
}
