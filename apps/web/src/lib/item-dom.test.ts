// @vitest-environment happy-dom
import { renderItemHtml } from '@openkeep/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { itemSelection, readItemRuns, setItemSelection } from './item-dom.js';

function field(html: string): HTMLElement {
  const el = document.createElement('div');
  el.contentEditable = 'true';
  el.innerHTML = html;
  document.body.append(el);
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('reading an item field back (COMP-02)', () => {
  it('reads what the browser writes: b/i, styled spans, NBSPs, a placeholder <br>', () => {
    const el = field(
      '<b>al</b><strong>pha</strong>\u00a0<span style="font-style: italic">x</span><i><span style="font-style: normal">y</span></i><br>',
    );
    expect(renderItemHtml({ block: 'p', runs: readItemRuns(el) })).toBe(
      '<p><strong>alpha</strong> <em>x</em>y</p>',
    );
  });

  it('reads underline from a tag or a text-decoration, and an emptied field as no runs', () => {
    expect(
      readItemRuns(field('<u>a</u><span style="text-decoration: underline">b</span>')),
    ).toEqual([{ text: 'ab', u: true }]);
    expect(readItemRuns(field('<br>'))).toEqual([]);
  });
});

describe('the caret as plain-text offsets', () => {
  it('round-trips a selection across formatted runs', () => {
    const el = field('ab<strong>cd</strong><em>ef</em>');
    setItemSelection(el, 1, 5);
    expect(itemSelection(el)).toEqual({ start: 1, end: 5 });
    setItemSelection(el, 6);
    expect(itemSelection(el)).toEqual({ start: 6, end: 6 });
  });

  it('is null when the selection is outside the field', () => {
    const el = field('inside');
    const other = field('outside');
    setItemSelection(other, 2);
    expect(itemSelection(el)).toBeNull();
  });
});
