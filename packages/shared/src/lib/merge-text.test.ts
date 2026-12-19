import { describe, expect, it } from 'vitest';
import { mergeText, tokenizeForMerge } from './merge-text.js';

describe('mergeText', () => {
  it('applies edits to different parts of the text (Keep, measured: disjoint)', () => {
    const base = '<p>OKP conflict probe</p>';
    const device = '<p>version AOKP conflict probe</p>';
    const server = '<p>OKP conflict probe version B</p>';
    expect(mergeText(base, server, device)).toEqual({
      text: '<p>version AOKP conflict probe version B</p>',
      overlapped: false,
    });
  });

  it('keeps both texts, the device first, when both changed the same part (Keep, measured: overlap)', () => {
    const base = '<p>OKP conflict probe</p>';
    expect(mergeText(base, '<p>entirely B</p>', '<p>entirely A</p>')).toEqual({
      text: '<p>entirely Aentirely B</p>',
      overlapped: true,
    });
  });

  it('takes one side when the other did not move', () => {
    expect(mergeText('a b', 'a b', 'a c').text).toBe('a c');
    expect(mergeText('a b', 'a c', 'a b').text).toBe('a c');
  });

  it('is a no-op when both made the same change', () => {
    expect(mergeText('one two', 'one three', 'one three')).toEqual({
      text: 'one three',
      overlapped: false,
    });
  });

  it('merges word edits in separate paragraphs', () => {
    const base = '<p>alpha beta</p><p>gamma delta</p>';
    const server = '<p>alpha BETA</p><p>gamma delta</p>';
    const device = '<p>alpha beta</p><p>gamma DELTA</p>';
    expect(mergeText(base, server, device).text).toBe('<p>alpha BETA</p><p>gamma DELTA</p>');
  });

  it('typing straight against a word inserts, it does not rewrite the word', () => {
    // Measured shape: "version A" typed before the first word, " version B" appended.
    expect(mergeText('original', 'original version B', 'version Aoriginal').text).toBe(
      'version Aoriginal version B',
    );
  });

  it('two insertions at the same point keep both, device first', () => {
    expect(mergeText('x', 'x S', 'x D').text).toBe('x D S');
  });

  it('with an empty base everything overlaps: device then server', () => {
    expect(mergeText('', 'server', 'device')).toEqual({ text: 'deviceserver', overlapped: true });
  });

  it('never splits a tag', () => {
    expect(tokenizeForMerge('<p>a&amp;b <strong>c</strong></p>')).toEqual([
      '<p>',
      'a',
      '&amp;',
      'b',
      ' ',
      '<strong>',
      'c',
      '</strong>',
      '</p>',
    ]);
  });

  it('handles a deletion on one side and an edit elsewhere on the other', () => {
    const base = 'one two three four five';
    const server = 'one three four five'; // deleted "two "
    const device = 'one two three four FIVE';
    expect(mergeText(base, server, device).text).toBe('one three four FIVE');
  });

  it('falls back to keeping both when the texts are too far apart to diff', () => {
    const base = Array.from({ length: 3000 }, (_, i) => `w${i}`).join(' ');
    const server = Array.from({ length: 3000 }, (_, i) => `s${i}`).join(' ');
    const device = Array.from({ length: 3000 }, (_, i) => `d${i}`).join(' ');
    const { text, overlapped } = mergeText(base, server, device);
    expect(overlapped).toBe(true);
    // Both whole texts, the device's first (they share only the trailing "2999").
    expect(text).toBe(`${device.slice(0, -4)}${server}`);
  });
});
