import { describe, expect, it } from 'vitest';
import { markdownFileName, noteToMarkdown, parseMarkdownNote } from './note-markdown.js';

const textNote = {
  title: 'Groceries',
  type: 'text' as const,
  bodyHtml: '<p>milk and <strong>eggs</strong></p>',
  items: [],
};

const listNote = {
  title: 'TODO',
  type: 'list' as const,
  bodyHtml: '',
  items: [
    { text: 'one', checked: false, indent: 0 as const },
    { text: 'sub', checked: true, indent: 1 as const },
  ],
};

describe('noteToMarkdown', () => {
  it('writes the title as an H1 and the body below it', () => {
    expect(noteToMarkdown(textNote)).toBe('# Groceries\n\nmilk and **eggs**\n');
  });

  it('writes checklists as task items, keeping indent and check state', () => {
    expect(noteToMarkdown(listNote)).toBe('# TODO\n\n- [ ] one\n  - [x] sub\n');
  });

  it('omits front matter unless asked, and skips defaults when asked', () => {
    expect(noteToMarkdown(textNote, {})).not.toContain('---');
    expect(
      noteToMarkdown(textNote, { labels: ['home', 'a b', 'x,y'], pinned: true, color: 'mint' }),
    ).toBe(
      '---\nlabels: [home, a b, "x,y"]\ncolor: mint\npinned: true\n---\n\n# Groceries\n\nmilk and **eggs**\n',
    );
  });

  it('handles an empty note', () => {
    expect(noteToMarkdown({ title: '', type: 'text', bodyHtml: '', items: [] })).toBe('');
  });
});

describe('parseMarkdownNote', () => {
  it('takes the title from the leading heading and consumes it', () => {
    const note = parseMarkdownNote('# Shopping\n\nmilk');
    expect(note.title).toBe('Shopping');
    expect(note.bodyHtml).toBe('<p>milk</p>');
  });

  it('falls back to the file name, tidied up', () => {
    const note = parseMarkdownNote('just text', 'my-first_note.md');
    expect(note.title).toBe('my first note');
    expect(note.type).toBe('text');
  });

  it('turns an all-task-item file into a checklist note', () => {
    const note = parseMarkdownNote('# TODO\n\n- [ ] one\n  - [x] sub');
    expect(note.type).toBe('list');
    expect(note.items).toEqual([
      { text: 'one', html: '', checked: false, indent: 0 },
      { text: 'sub', html: '', checked: true, indent: 1 },
    ]);
  });

  it('reads prose followed by task items as a mixed note (text, then its checklist)', () => {
    const note = parseMarkdownNote(
      '---\nitem_format: markdown\n---\n# Plan\n\nsome prose\n\n- [ ] one\n- [x] **two**',
    );
    expect(note.type).toBe('list');
    expect(note.bodyHtml).toBe('<p>some prose</p>');
    expect(note.items).toEqual([
      { text: 'one', html: '', checked: false, indent: 0 },
      { text: 'two', html: '<p><strong>two</strong></p>', checked: true, indent: 0 },
    ]);
  });

  it('keeps task items between paragraphs as literal text in a text note', () => {
    const note = parseMarkdownNote('# Plan\n\n- [ ] one\n\nsome prose');
    expect(note.type).toBe('text');
    expect(note.bodyHtml).toContain('[ ] one');
  });

  it('reads front matter and strips it from the body', () => {
    const note = parseMarkdownNote(
      '---\ntitle: From meta\nlabels: [home, work]\npinned: true\ncolor: mint\n---\n\nbody',
    );
    expect(note.title).toBe('From meta');
    expect(note.meta.labels).toEqual(['home', 'work']);
    expect(note.meta.pinned).toBe(true);
    expect(note.meta.color).toBe('mint');
    expect(note.bodyHtml).toBe('<p>body</p>');
  });

  it('keeps a quoted label with a comma in one piece', () => {
    const markdown = noteToMarkdown(textNote, { labels: ['x,y', 'z'] });
    expect(parseMarkdownNote(markdown).meta.labels).toEqual(['x,y', 'z']);
  });

  it('accepts Obsidian-style tags with hashes', () => {
    expect(parseMarkdownNote('---\ntags: #home, #work\n---\nx').meta.labels).toEqual([
      'home',
      'work',
    ]);
  });

  it('round-trips a note through markdown and back', () => {
    const back = parseMarkdownNote(noteToMarkdown(listNote));
    expect(back.title).toBe(listNote.title);
    expect(back.type).toBe('list');
    expect(back.items).toEqual(listNote.items.map((i) => ({ ...i, html: '' })));

    const backText = parseMarkdownNote(noteToMarkdown(textNote));
    expect(backText.title).toBe(textNote.title);
    expect(backText.bodyHtml).toBe(textNote.bodyHtml);
  });
});

describe('rich items in markdown', () => {
  const rich = {
    title: 'Rich',
    type: 'list' as const,
    bodyHtml: '<p>intro <em>text</em></p>',
    items: [
      {
        text: 'alpha b',
        html: '<p><strong>alpha</strong> b</p>',
        checked: false,
        indent: 0 as const,
      },
      { text: 'delta', html: '<p><em>delta</em></p>', checked: false, indent: 1 as const },
      { text: 'eps', html: '<p><u>eps</u></p>', checked: false, indent: 0 as const },
      { text: 'zeta', html: '<h1>zeta</h1>', checked: true, indent: 0 as const },
      { text: 'eta', html: '<h2><strong>eta</strong></h2>', checked: false, indent: 0 as const },
      { text: '# not a heading *x*', html: '', checked: false, indent: 0 as const },
    ],
  };

  it('writes marks as markdown and headings behind a # / ## marker after the box', () => {
    expect(noteToMarkdown(rich)).toBe(
      [
        '---',
        'item_format: markdown',
        '---',
        '',
        '# Rich',
        '',
        'intro *text*',
        '',
        '- [ ] **alpha** b',
        '  - [ ] *delta*',
        '- [ ] <u>eps</u>',
        '- [x] # zeta',
        '- [ ] ## **eta**',
        '- [ ] \\# not a heading \\*x\\*',
        '',
      ].join('\n'),
    );
  });

  it('round-trips a mixed note with rich items', () => {
    const back = parseMarkdownNote(noteToMarkdown(rich));
    expect(back.type).toBe('list');
    expect(back.bodyHtml).toBe(rich.bodyHtml);
    expect(back.items).toEqual(rich.items);
  });

  it('leaves task text it cannot hold as an item exactly as written', () => {
    const note = parseMarkdownNote(
      '---\nitem_format: markdown\n---\n- [ ] buy [milk](https://x.test)\n- [ ] ### three',
    );
    expect(note.items.map((i) => [i.text, i.html])).toEqual([
      ['buy [milk](https://x.test)', ''],
      ['### three', ''],
    ]);
  });
});

describe('markdown from before list items had formatting', () => {
  it("reads an older export's items as written: a literal * stays a *", () => {
    // What an export wrote before items held formatting: the raw text, nothing escaped.
    const old = parseMarkdownNote(
      '---\nlabels: [math]\n---\n\n# Sums\n\n- [ ] 2*3*4 = 24\n- [ ] a *star* b\n- [x] **not bold**',
    );
    expect(old.items.map((i) => [i.text, i.html])).toEqual([
      ['2*3*4 = 24', ''],
      ['a *star* b', ''],
      ['**not bold**', ''],
    ]);
  });

  it('marks an export whose items need markdown, and only that one', () => {
    const plain = {
      title: 'Plain',
      type: 'list' as const,
      bodyHtml: '',
      items: [{ text: 'milk', checked: false, indent: 0 as const }],
    };
    expect(noteToMarkdown(plain)).not.toContain('item_format');
    const starred = {
      ...plain,
      items: [{ text: 'a *star* b', checked: false, indent: 0 as const }],
    };
    const markdown = noteToMarkdown(starred);
    expect(markdown).toContain('item_format: markdown');
    expect(parseMarkdownNote(markdown).items[0]).toMatchObject({ text: 'a *star* b', html: '' });
  });
});

describe('markdownFileName', () => {
  it('builds a file-system safe name with an id suffix', () => {
    expect(markdownFileName('My note / draft', '0198abcd-1234')).toBe('My note draft-0198abcd.md');
    expect(markdownFileName('', '0198abcd-1234')).toBe('note-0198abcd.md');
  });
});

describe('keep_sharees front matter', () => {
  it('round-trips the people a note was shared with in Keep', () => {
    const markdown = noteToMarkdown(textNote, {
      keepSharees: ['ana@example.com', 'b+c@example.com'],
    });
    expect(markdown).toContain('keep_sharees: ["ana@example.com", "b+c@example.com"]');
    expect(parseMarkdownNote(markdown).meta.keepSharees).toEqual([
      'ana@example.com',
      'b+c@example.com',
    ]);
  });

  it('writes nothing when there is nobody, and reads a bare list too', () => {
    expect(noteToMarkdown(textNote, { keepSharees: [] })).not.toContain('keep_sharees');
    expect(
      parseMarkdownNote('---\nkeep_sharees: a@example.com, b@example.com\n---\nx').meta.keepSharees,
    ).toEqual(['a@example.com', 'b@example.com']);
  });
});
