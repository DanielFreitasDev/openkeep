import type { Node } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Extension } from '@tiptap/react';

/** Blocks with no way out downwards: the caret would be stuck in, or over, a last one. */
const DEAD_ENDS = ['table', 'codeBlock', 'horizontalRule'];

const blank = (doc: Node) => doc.type.schema.nodes.paragraph?.create();
const stuck = (doc: Node) => DEAD_ENDS.includes(doc.lastChild?.type.name ?? '');

/** The text as the editor shows it: with a line to write on under a last table, code or rule. */
export function withRoomBelow(doc: Node): Node {
  const line = stuck(doc) && blank(doc);
  return line ? doc.copy(doc.content.addToEnd(line)) : doc;
}

/**
 * That line. TipTap's own (`TrailingNode`) also goes under a heading, a list or
 * a quote, which Enter already leaves and where Keep shows nothing, and it was a
 * step to undo in a note that had only been opened.
 */
export const RoomBelow = Extension.create({
  name: 'roomBelow',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, _oldState, { doc, tr }) => {
          const line = stuck(doc) && blank(doc);
          if (!line) return;
          tr.insert(doc.content.size, line);
          // Under what was just typed it goes and comes back with it; under what
          // was already there it is nobody's edit.
          return transactions.some((t) => t.docChanged) ? tr : tr.setMeta('addToHistory', false);
        },
      }),
    ];
  },
});
