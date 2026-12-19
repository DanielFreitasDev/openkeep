import { describe, expect, it } from 'vitest';
import {
  bodyHtmlToItems,
  canonicalItemHtml,
  clearItemFormatting,
  deleteItemRange,
  itemDisplayHtml,
  itemFields,
  itemHtmlToText,
  itemsToBodyHtml,
  itemsToBulletHtml,
  joinItems,
  markActive,
  parseItemHtml,
  renderItemHtml,
  retextItem,
  richItemOf,
  setItemBlock,
  splitItem,
  toggleItemMark,
} from './item-html.js';

describe('item html canonical form', () => {
  it('is empty for a plain Normal item', () => {
    expect(canonicalItemHtml('<p>milk</p>')).toBe('');
    expect(canonicalItemHtml('')).toBe('');
  });

  it('normalizes b/i to strong/em, nests strong > em > u and merges equal runs', () => {
    expect(canonicalItemHtml('<p><b>al</b><b>pha</b> <u><i>x</i></u></p>')).toBe(
      '<p><strong>alpha</strong> <em><u>x</u></em></p>',
    );
    expect(canonicalItemHtml('<h1><em><strong>t</strong></em></h1>')).toBe(
      '<h1><strong><em>t</em></strong></h1>',
    );
  });

  it('keeps one block: unknown tags unwrap, a second block joins with a space', () => {
    expect(canonicalItemHtml('<h2><span>a</span></h2><p><s>b</s></p><br>')).toBe('<h2>a b</h2>');
    expect(canonicalItemHtml('<h3><strong>x</strong></h3>')).toBe('<p><strong>x</strong></p>');
  });

  it('escapes text and turns NBSP into a plain space', () => {
    expect(canonicalItemHtml('<p><u>a&lt;b&amp;\u00a0c</u></p>')).toBe(
      '<p><u>a&lt;b&amp; c</u></p>',
    );
    expect(itemHtmlToText('<p><u>a&lt;b\u00a0c</u></p>')).toBe('a<b c');
  });

  it('shows a plain item as one paragraph', () => {
    expect(itemDisplayHtml({ text: 'a & b', html: '' })).toBe('<p>a &amp; b</p>');
    expect(itemDisplayHtml({ text: 'x', html: '<h1>x</h1>' })).toBe('<h1>x</h1>');
  });
});

describe('item editing', () => {
  const delta = parseItemHtml('<p><em>delta italic</em></p>');

  it('split keeps the marks on both halves (Keep: "delta |italic")', () => {
    const [left, right] = splitItem(delta, 6);
    expect(renderItemHtml(left)).toBe('<p><em>delta </em></p>');
    expect(renderItemHtml(right)).toBe('<p><em>italic</em></p>');
  });

  it('Enter at the end of a heading makes a Normal item; in the middle both stay headings', () => {
    const heading = parseItemHtml('<h1>zeta heading</h1>');
    const [left, right] = splitItem(heading, 12);
    expect(renderItemHtml(left)).toBe('<h1>zeta heading</h1>');
    expect(right).toEqual({ block: 'p', runs: [] });
    const [a, b] = splitItem(heading, 4);
    expect(renderItemHtml(a)).toBe('<h1>zeta</h1>');
    expect(renderItemHtml(b)).toBe('<h1> heading</h1>');
  });

  it('takes a range out, marks intact on both sides (Enter over a selection)', () => {
    const item = parseItemHtml('<h2><strong>alpha</strong> <em>beta</em></h2>');
    expect(renderItemHtml(deleteItemRange(item, 3, 7))).toBe(
      '<h2><strong>alp</strong><em>eta</em></h2>',
    );
    expect(deleteItemRange(item, 2, 2)).toBe(item);
  });

  it('joins an item into the previous one, which keeps its block', () => {
    const joined = joinItems(
      parseItemHtml('<h1><strong>a</strong></h1>'),
      parseItemHtml('<p>b</p>'),
    );
    expect(renderItemHtml(joined)).toBe('<h1><strong>a</strong>b</h1>');
  });

  it('toggles a mark on a selection: on unless all of it already has it', () => {
    const item = richItemOf({ text: 'alpha b' });
    const bold = toggleItemMark(item, 0, 7, 'b');
    expect(renderItemHtml(bold)).toBe('<p><strong>alpha b</strong></p>');
    // Keep: selecting a bold item and pressing Ctrl+B removes the bold.
    expect(renderItemHtml(toggleItemMark(bold, 0, 7, 'b'))).toBe('');
    const partial = toggleItemMark(item, 2, 5, 'u');
    expect(renderItemHtml(partial)).toBe('<p>al<u>pha</u> b</p>');
    expect(renderItemHtml(toggleItemMark(partial, 0, 7, 'u'))).toBe('<p><u>alpha b</u></p>');
    expect(toggleItemMark(item, 3, 3, 'b')).toBe(item);
  });

  it('reports a mark as active for a selection or the character before a caret', () => {
    const item = parseItemHtml('<p>ab<strong>cd</strong></p>');
    expect(markActive(item, 2, 4, 'b')).toBe(true);
    expect(markActive(item, 1, 4, 'b')).toBe(false);
    expect(markActive(item, 3, 3, 'b')).toBe(true);
    expect(markActive(item, 1, 1, 'b')).toBe(false);
    expect(markActive(item, 0, 0, 'b')).toBe(false);
  });

  it('sets the block and clears formatting', () => {
    const item = parseItemHtml('<p><strong>alpha</strong> <em>b</em></p>');
    expect(renderItemHtml(setItemBlock(item, 'h2'))).toBe(
      '<h2><strong>alpha</strong> <em>b</em></h2>',
    );
    const heading = setItemBlock(item, 'h1');
    expect(renderItemHtml(clearItemFormatting(heading, 0, 0))).toBe('');
    expect(renderItemHtml(clearItemFormatting(heading, 0, 3))).toBe(
      '<p>alp<strong>ha</strong> <em>b</em></p>',
    );
  });

  it('a plain-text write keeps the block and drops the marks', () => {
    const item = { text: 'zeta', html: '<h1><em>zeta</em></h1>' };
    expect(retextItem(item, 'zeta')).toEqual({ text: 'zeta', html: '<h1><em>zeta</em></h1>' });
    expect(retextItem(item, 'zeta 2')).toEqual({ text: 'zeta 2', html: '<h1>zeta 2</h1>' });
    expect(retextItem({ text: 'a', html: '<p><u>a</u></p>' }, 'b')).toEqual({
      text: 'b',
      html: '',
    });
  });
});

describe('list ⇄ text conversions', () => {
  const items = [
    { text: 'alpha', html: '<p><strong>alpha</strong></p>', checked: false, indent: 0 as const },
    { text: ' b', html: '', checked: false, indent: 0 as const },
    { text: 'zeta heading', html: '<h1>zeta heading</h1>', checked: false, indent: 1 as const },
    { text: '', html: '', checked: false, indent: 0 as const },
    { text: 'eta', html: '<h1>eta</h1>', checked: true, indent: 0 as const },
  ];

  it('items become paragraphs and headings with their marks (Keep "Hide checkboxes")', () => {
    expect(itemsToBodyHtml(items)).toBe(
      '<p><strong>alpha</strong></p><p> b</p><h1>zeta heading</h1><h1>eta</h1>',
    );
  });

  it('paragraphs and headings become unchecked items with their marks (Keep "Show checkboxes")', () => {
    const back = bodyHtmlToItems(itemsToBodyHtml(items));
    expect(back).toEqual([
      { text: 'alpha', html: '<p><strong>alpha</strong></p>', checked: false, indent: 0 },
      { text: ' b', html: '', checked: false, indent: 0 },
      { text: 'zeta heading', html: '<h1>zeta heading</h1>', checked: false, indent: 0 },
      { text: 'eta', html: '<h1>eta</h1>', checked: false, indent: 0 },
    ]);
  });

  it('keeps a trailing space, splits <br> lines and reads typed markers and boxes', () => {
    expect(
      bodyHtmlToItems('<p><em>delta </em></p><p>one<br><u>two</u></p><p>  - [x] done</p>').map(
        (i) => [i.text, i.html, i.checked, i.indent],
      ),
    ).toEqual([
      ['delta ', '<p><em>delta </em></p>', false, 0],
      ['one', '', false, 0],
      ['two', '<p><u>two</u></p>', false, 0],
      ['done', '', true, 1],
    ]);
  });

  it('converts markdown lists marker for marker, nesting and boxes included', () => {
    const html =
      '<ul><li><p>a</p><ul><li><p>[x] <strong>b</strong></p></li></ul></li></ul><pre><code>x\ny</code></pre>';
    expect(bodyHtmlToItems(html).map((i) => [i.text, i.html, i.checked, i.indent])).toEqual([
      ['a', '', false, 0],
      ['b', '<p><strong>b</strong></p>', true, 1],
      ['x', '', false, 0],
      ['y', '', false, 0],
    ]);
  });

  it('writes the extras bullet list with inline marks and the one nesting level', () => {
    const html = itemsToBulletHtml(items);
    expect(html).toBe(
      '<ul><li><strong>alpha</strong></li><li> b<ul><li>zeta heading</li></ul></li><li>eta</li></ul>',
    );
    expect(bodyHtmlToItems(html).map((i) => [i.text, i.indent])).toEqual([
      ['alpha', 0],
      [' b', 0],
      ['zeta heading', 1],
      ['eta', 0],
    ]);
  });

  it('caps item text without leaving a half-built html', () => {
    const [item] = bodyHtmlToItems('<p><strong>abcdef</strong></p>', 3);
    expect(item).toMatchObject({ text: 'abc', html: '<p><strong>abc</strong></p>' });
  });

  it('itemFields derives both forms', () => {
    expect(itemFields({ block: 'h2', runs: [{ text: 'x', u: true }] })).toEqual({
      text: 'x',
      html: '<h2><u>x</u></h2>',
    });
  });
});
