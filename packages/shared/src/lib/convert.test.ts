import { describe, expect, it } from 'vitest';
import { LIMITS } from '../constants/limits.js';
import { idsOfLines, itemsToText, textToItems } from './convert.js';

const p = (text: string) => `<p>${text}</p>`;
const item = (text: string, over: { checked?: boolean; indent?: 0 | 1; html?: string } = {}) => ({
  text,
  html: '',
  checked: false,
  indent: 0 as 0 | 1,
  ...over,
});
const keep = { bullets: false, checkedLast: true };

describe('textToItems', () => {
  it('makes an item of every line, formatting included', () => {
    const { items } = textToItems(`${p('milk')}<h1>Bakery</h1>${p('<strong>bread</strong>')}`);
    expect(items?.map((i) => [i.text, i.html, i.checked])).toEqual([
      ['milk', '', false],
      ['Bakery', '<h1>Bakery</h1>', false],
      ['bread', '<p><strong>bread</strong></p>', false],
    ]);
  });

  it('refuses what does not fit rather than cut it', () => {
    const full = p('a'.repeat(LIMITS.itemTextMax));
    expect(textToItems(full + p('b').repeat(LIMITS.itemsPerNoteMax - 1)).refused).toBeUndefined();
    expect(textToItems(p('a'.repeat(LIMITS.itemTextMax + 1))).refused).toBe(
      'convert_line_too_long',
    );
    expect(textToItems(p('b').repeat(LIMITS.itemsPerNoteMax + 1)).refused).toBe(
      'convert_too_many_lines',
    );
  });
});

describe('idsOfLines', () => {
  const ids = (lines: string, named: string) =>
    idsOfLines(
      lines.split(' '),
      named.split(' ').map((text, i) => ({ id: String(i + 1), text })),
    ).map((id) => id ?? '-');

  it('knows a line by where it is and by what it says', () => {
    expect(ids('milk bread eggs', 'milk bread eggs')).toEqual(['1', '2', '3']);
    // Changed on another device: still the same line.
    expect(ids('milk rolls eggs', 'milk bread eggs')).toEqual(['1', '2', '3']);
    expect(ids('jam milk bread', 'milk bread')).toEqual(['-', '1', '2']);
    expect(ids('milk jam bread', 'milk bread')).toEqual(['1', '-', '2']);
    expect(ids('milk eggs', 'milk bread eggs')).toEqual(['1', '3']);
    expect(ids('a x c y e', 'a b c e')).toEqual(['1', '-', '3', '-', '4']);
    expect(ids('milk milk milk', 'milk milk')).toEqual(['1', '2', '-']);
    expect(ids('milk', '')).toEqual(['1']);
    expect(idsOfLines(['milk'], [])).toEqual([undefined]);
  });

  it('gives no id twice', () => {
    for (const [lines, named] of [
      ['a b a b', 'b a'],
      ['x a b y', 'a x b'],
      ['c b a', 'a b c d'],
    ] as const) {
      const given = ids(lines, named).filter((id) => id !== '-');
      expect(new Set(given).size, `${lines} / ${named}`).toBe(given.length);
    }
  });
});

describe('itemsToText', () => {
  const items = [item('eggs', { checked: true }), item('milk'), item('skimmed', { indent: 1 })];

  it('writes a line per item, the ticked ones where the list shows them', () => {
    expect(itemsToText({ bodyHtml: '', items }, keep).bodyHtml).toBe(
      p('milk') + p('skimmed') + p('eggs'),
    );
    expect(itemsToText({ bodyHtml: '', items }, { ...keep, checkedLast: false }).bodyHtml).toBe(
      p('eggs') + p('milk') + p('skimmed'),
    );
  });

  it('as an extra, writes a bullet list in the order of the items', () => {
    expect(itemsToText({ bodyHtml: '', items }, { ...keep, bullets: true }).bodyHtml).toBe(
      '<ul><li>eggs</li><li>milk<ul><li>skimmed</li></ul></li></ul>',
    );
  });

  it('puts the items after a mixed note’s own text, and drops a blank leftover', () => {
    const list = [item('milk')];
    expect(itemsToText({ bodyHtml: p('For the week'), items: list }, keep).bodyHtml).toBe(
      p('For the week') + p('milk'),
    );
    expect(itemsToText({ bodyHtml: '<p></p>', items: list }, keep).bodyHtml).toBe(p('milk'));
  });

  it('refuses a text longer than a note takes', () => {
    const long = Array.from({ length: 21 }, () => item('x'.repeat(LIMITS.itemTextMax)));
    expect(itemsToText({ bodyHtml: '', items: long }, keep).refused).toBe('convert_list_too_long');
  });
});
