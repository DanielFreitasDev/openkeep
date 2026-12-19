import { describe, expect, it } from 'vitest';
import { contentHash } from './content-hash.js';

describe('contentHash', () => {
  it('is stable and 16 hex digits long', () => {
    expect(contentHash('hello')).toBe(contentHash('hello'));
    expect(contentHash('hello')).toMatch(/^[0-9a-f]{16}$/);
    expect(contentHash('')).toMatch(/^[0-9a-f]{16}$/);
  });

  it('tells apart texts that differ by one character, order or length', () => {
    const seen = new Set(
      ['<p>a</p>', '<p>b</p>', '<p>ab</p>', '<p>ba</p>', '<p>a</p><p></p>', 'ação', 'acao', ''].map(
        contentHash,
      ),
    );
    expect(seen.size).toBe(8);
  });

  it('handles a body at the size limit', () => {
    const big = 'x'.repeat(100_000);
    expect(contentHash(big)).not.toBe(contentHash(`${big}y`));
  });
});
