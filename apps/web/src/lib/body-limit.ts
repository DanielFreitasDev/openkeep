import { htmlToPlainText, LIMITS } from '@openkeep/shared';
import type { Node } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Extension, getHTMLFromFragment } from '@tiptap/react';

const MAX = LIMITS.noteBodyTextMax;

const lengths = new WeakMap<Node, number>();

/**
 * The characters the server counts, and the empty lines at the end, which it
 * does not and Keep does. A document a quarter that size is not worth counting.
 */
function textLength(doc: Node): number {
  if (doc.content.size < MAX / 4) return 0;
  let length = lengths.get(doc);
  if (length === undefined) {
    length = Math.max(
      htmlToPlainText(getHTMLFromFragment(doc.content, doc.type.schema)).length,
      doc.textBetween(0, doc.content.size, '\n', '\n').length,
    );
    lengths.set(doc, length);
  }
  return length;
}

/**
 * Keep's limit on a note's text (measured 2026-12-22): once it is full a key
 * types nothing, and a paste goes in as far as it fits. `onFull` hears, as the
 * text or the caret changes, whether that is the case.
 */
export const BodyLimit = Extension.create<{ onFull?: ((full: boolean) => void) | undefined }>({
  name: 'bodyLimit',

  addOptions() {
    return { onFull: undefined };
  },

  onUpdate() {
    this.options.onFull?.(textLength(this.editor.state.doc) >= MAX);
  },
  onSelectionUpdate() {
    this.options.onFull?.(textLength(this.editor.state.doc) >= MAX);
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, before, after) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          // The note's own text, set from outside or undone, is never cut.
          if (transactions.some((tr) => tr.getMeta('preventUpdate') || tr.getMeta('history$'))) {
            return null;
          }
          const length = textLength(after.doc);
          if (length <= MAX || length <= textLength(before.doc)) return null;
          const tr = after.tr;
          let over = length - MAX;
          // What came in ends at the caret. The end of a paragraph is one
          // character and two positions, so it can take more than one round.
          for (let round = 0; over > 0 && round < 100; round++) {
            const { to } = tr.selection;
            if (to <= 1) break;
            tr.delete(Math.max(0, to - over), to);
            over = textLength(tr.doc) - MAX;
          }
          return over > 0
            ? after.tr.replaceWith(0, after.doc.content.size, before.doc.content)
            : tr;
        },
      }),
    ];
  },
});
