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
    // Whatever else each of them changed.
    expect(mergeText('a b c', 'a B c d', 'z a B c').text).toBe('z a B c d');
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

  it.each([
    ['a line', '<p>zero one</p>', '<p>zero one two</p>'],
    ['a new line', '<p>zero</p><p>one</p>', '<p>zero</p><p>one two</p>'],
    ['another line', '<p>zero</p><p>one</p>', '<p>zero</p><p>one</p><p>two</p>'],
    ['a list', '<p>zero</p><ul><li>one</li></ul>', '<p>zero</p><ul><li>one</li><li>two</li></ul>'],
    ['bold', '<p>zero <strong>one</strong></p>', '<p>zero <strong>one two</strong></p>'],
    ['a line left blank', '<p>zero</p><p></p>', '<p>zero</p><p>two</p>'],
    ['in front, too', '<p>zero one</p>', '<p>big zero, not one</p><p>two</p>'],
  ])('keeps once what one side typed and the other went on from: %s', (_, one, two) => {
    const base = '<p>zero</p>';
    expect(mergeText(base, two, one)).toEqual({ text: two, overlapped: false });
    expect(mergeText(base, one, two)).toEqual({ text: two, overlapped: false });
    // Written over words that the server has yet to get from another tab.
    expect(mergeText(one, base, two).text).toBe(two);
  });

  it('keeps once a line that both have, wherever one of them went on', () => {
    const base = '<p>one</p><p>two</p>';
    const line = '<p>one</p><p>new</p><p>two</p>';
    const more = '<p>big one</p><p>new</p><p>two</p>';
    expect(mergeText(base, more, line)).toEqual({ text: more, overlapped: false });
    expect(mergeText(base, line, more)).toEqual({ text: more, overlapped: false });
  });

  it('keeps once what goes on in one place, with something else rewritten', () => {
    const [base, one, two] = ['new: zero', 'new: zero one', 'old: zero one two'];
    expect(mergeText(base, two, one)).toEqual({ text: two, overlapped: false });
    expect(mergeText(base, one, two)).toEqual({ text: two, overlapped: false });
  });

  it('goes word for word: a 1 is not part of a 10', () => {
    expect(mergeText('room', 'room 10', 'room 1').text).toBe('room 1 10');
    expect(mergeText('room', 'room 1', 'room 10').text).toBe('room 10 1');
  });

  it('lets go of what one side deleted, though the other still has it', () => {
    expect(mergeText('one two three', 'one two three four', 'one three').text).toBe(
      'one three four',
    );
    expect(mergeText('one two three', 'one three', 'one two three four').text).toBe(
      'one three four',
    );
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
