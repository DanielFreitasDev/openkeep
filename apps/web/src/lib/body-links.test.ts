// @vitest-environment happy-dom
import { Editor } from '@tiptap/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paragraphLinks, RELINK_MS, setBodyLinks } from './body-links.js';
import { noteExtensions } from './tiptap.js';

let editor: Editor | null = null;

function open(content: string): Editor {
  editor = new Editor({ extensions: noteExtensions('Note'), content });
  return editor;
}
const shown = (ed: Editor) =>
  [...ed.view.dom.querySelectorAll('a')].map((a) => `${a.textContent} → ${a.getAttribute('href')}`);
const labels = {
  labels: [{ id: 'l1', name: 'Trips' }],
  labelHref: (id: string) => `/#label/${id}`,
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  editor?.destroy();
  editor = null;
  vi.useRealTimers();
});

describe('BodyLinks', () => {
  it('shows addresses and the labels of the note as links, and keeps the plain words', () => {
    const html = '<p>see example.com, #trips and #work</p><p>a@example.com</p>';
    const ed = open(html);
    expect(shown(ed)).toEqual([
      'example.com → http://example.com',
      'a@example.com → mailto:a@example.com',
    ]);
    setBodyLinks(ed, labels);
    expect(shown(ed)).toEqual([
      'example.com → http://example.com',
      '#trips → /#label/l1',
      'a@example.com → mailto:a@example.com',
    ]);
    expect(ed.getHTML()).toBe(html);
  });

  it('leaves code and written links alone', () => {
    const ed = open(
      '<p><code>example.com</code> <a href="https://a.example">b.example.com</a></p>',
    );
    expect(shown(ed)).toEqual(['b.example.com → https://a.example']);
  });

  it('reads the words again once the typing stops, outside the undo steps', () => {
    const ed = open('<p>go to:</p>');
    const updates = vi.fn();
    ed.on('update', updates);
    ed.commands.insertContentAt(7, ' example.com');
    expect(shown(ed)).toEqual([]);
    vi.advanceTimersByTime(RELINK_MS);
    expect(shown(ed)).toEqual(['example.com → http://example.com']);
    expect(updates).toHaveBeenCalledTimes(1);
    ed.commands.undo();
    expect(ed.getText()).toBe('go to:');
  });
});

describe('paragraphLinks', () => {
  const read = (html: string) => {
    const first = open(html).state.doc.firstChild;
    return first ? paragraphLinks(first, labels.labels) : [];
  };

  it('counts positions as the paragraph does, past an inner break', () => {
    expect(read('<p>ab<br>example.com</p>')).toEqual([
      { from: 3, to: 14, target: 'http://example.com', kind: 'web', marked: false },
    ]);
  });

  it('takes a link whose words change format half way as one', () => {
    expect(read('<p><a href="https://a.example">one <strong>two</strong></a> #trips</p>')).toEqual([
      { from: 0, to: 7, target: 'https://a.example', kind: 'web', marked: true },
      { from: 8, to: 14, target: 'l1', kind: 'label', marked: false },
    ]);
  });
});
