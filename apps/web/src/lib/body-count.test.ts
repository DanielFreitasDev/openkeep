import { LIMITS } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import { countBody, countedText, isNearBodyLimit } from './body-count.js';

describe('countBody', () => {
  it('counts an empty or blank body as zero words', () => {
    expect(countBody('')).toEqual({ words: 0, chars: 0 });
    expect(countBody('   \n\t ')).toEqual({ words: 0, chars: 6 });
  });

  it('counts words across any run of whitespace', () => {
    expect(countBody('two words').words).toBe(2);
    expect(countBody('  many   spaces\n\nand\tlines  ').words).toBe(4);
  });

  it('counts characters as the raw length, not the trimmed one', () => {
    expect(countBody('ab cd').chars).toBe(5);
    expect(countBody(' ab ').chars).toBe(4);
  });
});

describe('countedText', () => {
  it('reads the items of a list note, one per line', () => {
    const items = [{ text: 'milk' }, { text: 'two eggs' }];
    const text = countedText(true, items, 'ignored body');
    expect(text).toBe('milk\ntwo eggs');
    expect(countBody(text).words).toBe(3);
  });

  it('reads the body text of a text note, and nothing before it is ready', () => {
    expect(countedText(false, [{ text: 'ignored' }], 'hello there')).toBe('hello there');
    expect(countedText(false, [], null)).toBe('');
    expect(countedText(false, [], undefined)).toBe('');
  });

  it('counts a list with no items as empty', () => {
    expect(countBody(countedText(true, [], 'body')).words).toBe(0);
  });
});

describe('isNearBodyLimit', () => {
  it('uses the server ceiling the body is enforced against', () => {
    expect(LIMITS.noteBodyTextMax).toBe(20_000);
  });

  it('stays normal at 17,999 characters and warns from 18,000', () => {
    expect(isNearBodyLimit(0)).toBe(false);
    expect(isNearBodyLimit(17_999)).toBe(false);
    expect(isNearBodyLimit(18_000)).toBe(true);
    expect(isNearBodyLimit(LIMITS.noteBodyTextMax)).toBe(true);
  });
});
