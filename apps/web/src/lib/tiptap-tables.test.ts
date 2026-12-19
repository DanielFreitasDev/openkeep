// @vitest-environment happy-dom
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';
import { NOTE_INPUT_RULES, noteExtensions } from './tiptap.js';

/**
 * Tables are "simple" on purpose (DECISIONS #37): no merged cells, no widths,
 * no alignment, and always a rectangle. The sanitizer enforces it on the
 * server; these tests pin the editor's half, which is what a table pasted from
 * a web page goes through before the first save.
 */

let editor: Editor | null = null;

function makeEditor(): Editor {
  editor = new Editor({
    extensions: noteExtensions('Note'),
    enableInputRules: NOTE_INPUT_RULES,
    enablePasteRules: false,
    content: '<p></p>',
  });
  return editor;
}

/**
 * Content arrives as a transaction, the way a paste or an editor `setContent`
 * does. (The constructor's own `content` builds the first document without
 * one, so the repair plugin never sees it.)
 */
function load(html: string): Editor {
  const ed = makeEditor();
  ed.commands.setContent(html);
  return ed;
}

const SPAN_ATTRIBUTES = /colspan|rowspan|colwidth|align|data-x/;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

/** Cell node-type names per row, read off the document. */
function grid(ed: Editor): string[][] {
  const rows: string[][] = [];
  ed.state.doc.descendants((node) => {
    if (node.type.name === 'tableRow') {
      const cells: string[] = [];
      node.forEach((cell) => {
        cells.push(cell.type.name);
      });
      rows.push(cells);
    }
  });
  return rows;
}

describe('table cells', () => {
  it('drops colspan and rowspan from set content and never renders them', () => {
    const ed = load(
      `<table><tbody>
        <tr><th>h1</th><th>h2</th><th>h3</th></tr>
        <tr><td colspan="2" rowspan="2">merged</td><td>c2</td></tr>
        <tr><td>c3</td></tr>
      </tbody></table>`,
    );
    const html = ed.getHTML();
    expect(html).not.toMatch(SPAN_ATTRIBUTES);
    expect(html).toContain('merged');
    // The merged cell arrives as one plain cell, and the grid is a rectangle.
    const widths = grid(ed).map((row) => row.length);
    expect(widths).toEqual([3, 3, 3]);
  });

  it('drops the attributes on a pasted cell, header cells included', () => {
    const ed = load(
      '<table><tr><th colspan="2" data-x="1">h</th></tr><tr><td colwidth="100" align="right">c</td><td>d</td></tr></table>',
    );
    expect(ed.getHTML()).not.toMatch(SPAN_ATTRIBUTES);
    expect(grid(ed).map((row) => row.length)).toEqual([2, 2]);
  });

  it('pads a short row so the grid stays rectangular', () => {
    const ed = load(
      '<table><tbody><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>d</td></tr></tbody></table>',
    );
    expect(grid(ed)).toEqual([
      ['tableCell', 'tableCell', 'tableCell'],
      ['tableCell', 'tableCell', 'tableCell'],
    ]);
    // Padding is a repair, not a step of its own: one undo takes the whole
    // paste away instead of stopping on a ragged table.
    ed.commands.undo();
    expect(grid(ed)).toEqual([]);
  });

  it('keeps a table rectangular after a cell is removed by an edit', () => {
    const ed = load(
      '<table><tbody><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></tbody></table>',
    );
    expect(grid(ed).map((row) => row.length)).toEqual([2, 2]);
    // Delete the first cell of the second row straight through a transaction.
    let from = -1;
    let to = -1;
    let seenRows = 0;
    ed.state.doc.descendants((node, pos) => {
      if (node.type.name === 'tableRow') {
        seenRows += 1;
        if (seenRows === 2) {
          from = pos + 1;
          to = pos + 1 + node.firstChild!.nodeSize;
        }
      }
    });
    ed.view.dispatch(ed.state.tr.delete(from, to));
    expect(grid(ed).map((row) => row.length)).toEqual([2, 2]);
  });
});

describe('insertTable', () => {
  it('makes a 3×3 grid with a header row', () => {
    const ed = makeEditor();
    ed.commands.focus('end');
    ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    expect(grid(ed)).toEqual([
      ['tableHeader', 'tableHeader', 'tableHeader'],
      ['tableCell', 'tableCell', 'tableCell'],
      ['tableCell', 'tableCell', 'tableCell'],
    ]);
    const html = ed.getHTML();
    expect(html).not.toMatch(SPAN_ATTRIBUTES);
  });
});
