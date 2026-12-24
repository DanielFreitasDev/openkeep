import { findLinks, type TextLink } from '@openkeep/shared';
import type { Editor } from '@tiptap/react';
import { paragraphLinks } from './body-links.js';
import type { CardLinks } from './card-html.js';
import { itemSelection, setItemSelection, textRange } from './item-dom.js';

/** The caret in the title, in the body or in an item, and the words around it. */
export interface CaretSpot {
  kind: 'title' | 'body' | 'item';
  field: HTMLElement;
  /** The title, the item, or the paragraph of the body the caret is in. */
  text: string;
  /** Where `text` starts in the field. */
  start: number;
  /** Where the caret is in `text`. */
  at: number;
  links: (labels: CardLinks['labels']) => TextLink[];
  /** Where a piece of `text` is on the screen. */
  rect: (from: number, to: number) => DOMRect;
  /** Writes over a piece of `text`, as typing would. */
  write: (from: number, to: number, words: string) => void;
  /** The focus back in the field, and the caret where it was. */
  resume: () => void;
}

export const sameSpot = (a: CaretSpot | null, b: CaretSpot | null) =>
  a?.field === b?.field && a?.text === b?.text && a?.start === b?.start && a?.at === b?.at;

const typeOver = (words: string) => document.execCommand('insertText', false, words);

function titleSpot(field: HTMLTextAreaElement): CaretSpot | null {
  const { value: text, selectionStart: at } = field;
  // The layer that draws the words (`TitleField`).
  const words = field.previousElementSibling as HTMLElement;
  if (at !== field.selectionEnd) return null;
  return {
    kind: 'title',
    field,
    text,
    start: 0,
    at,
    links: (labels) => findLinks(text, labels),
    rect: (from, to) => textRange(words, from, to).getBoundingClientRect(),
    write: (from, to, typed) => {
      field.setSelectionRange(from, to);
      typeOver(typed);
    },
    resume: () => {
      field.focus();
      field.setSelectionRange(at, at);
    },
  };
}

function itemSpot(field: HTMLElement): CaretSpot | null {
  const selection = itemSelection(field);
  if (!selection || selection.start !== selection.end) return null;
  const at = selection.end;
  const text = field.textContent.replace(/\u00a0/g, ' ');
  return {
    kind: 'item',
    field,
    text,
    start: 0,
    at,
    links: (labels) => findLinks(text, labels),
    rect: (from, to) => textRange(field, from, to).getBoundingClientRect(),
    write: (from, to, typed) => {
      setItemSelection(field, from, to);
      typeOver(typed);
    },
    resume: () => {
      field.focus();
      setItemSelection(field, at);
    },
  };
}

function bodySpot(editor: Editor): CaretSpot | null {
  const { state, view } = editor;
  const { $head, empty } = state.selection;
  const paragraph = $head.parent;
  const code = paragraph.type.spec.code || editor.isActive('code');
  if (!empty || !paragraph.isTextblock || code) return null;
  const start = $head.start();
  return {
    kind: 'body',
    field: view.dom,
    text: paragraph.textBetween(0, paragraph.content.size, undefined, '\n'),
    start,
    at: $head.parentOffset,
    links: (labels) => paragraphLinks(paragraph, labels),
    rect: (from, to) => {
      const range = document.createRange();
      const first = view.domAtPos(start + from, 1);
      const last = view.domAtPos(start + to, -1);
      range.setStart(first.node, first.offset);
      range.setEnd(last.node, last.offset);
      return range.getBoundingClientRect();
    },
    write: (from, to, typed) =>
      view.dispatch(view.state.tr.insertText(typed, start + from, start + to)),
    resume: () => view.focus(),
  };
}

/** Where the caret is among the fields under `root`; null when it is in none, or selects. */
export function caretSpot(root: HTMLElement, editor: Editor | null): CaretSpot | null {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !root.contains(field)) return null;
  if (editor && !editor.isDestroyed && field === editor.view.dom) return bodySpot(editor);
  if (field instanceof HTMLTextAreaElement)
    return 'noteTitle' in field.dataset ? titleSpot(field) : null;
  return field.matches('.list-item-text') ? itemSpot(field) : null;
}
