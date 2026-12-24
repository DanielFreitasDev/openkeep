import { describe, expect, it } from 'vitest';
import { bestOption, completedOptions, hashWord, labelOptions, nextOption } from './caret-menu.js';

const tree = (...paths: string[]) =>
  paths.map((path) => ({ label: { id: path, name: path.split('/').at(-1) ?? '' }, path }));
/** Rows as `Work`, `+ Create`, `✓ milk`. */
const read = (options: ReturnType<typeof labelOptions>) =>
  options.map((o) => ({ label: '', create: '+ ', item: '✓ ' })[o.kind] + o.text);

describe('hashWord', () => {
  it('is the word with a # right before the caret', () => {
    expect(hashWord('buy #tr', 7)).toEqual({ from: 4, query: 'tr' });
    expect(hashWord('#', 1)).toEqual({ from: 0, query: '' });
    expect(hashWord('one\n#two', 8)).toEqual({ from: 4, query: 'two' });
    expect(hashWord('#work/ideas now', 11)).toEqual({ from: 0, query: 'work/ideas' });
  });

  it('is none after a space, inside another word, or without a #', () => {
    expect(hashWord('#work ', 6)).toBeNull();
    expect(hashWord('a#b', 3)).toBeNull();
    expect(hashWord('work', 4)).toBeNull();
  });
});

describe('labelOptions', () => {
  const some = tree('Trips', 'Work', 'Work/Ideas', 'work out');

  it('offers the labels that have the word in them, and to make it one', () => {
    expect(read(labelOptions(some, 'or', { full: false }))).toEqual([
      'Work',
      'Work/Ideas',
      'work out',
      '+ or',
    ]);
    expect(read(labelOptions(some, 'WORK', { full: false }))).toEqual([
      'Work',
      'Work/Ideas',
      'work out',
    ]);
    expect(read(labelOptions(some, '', { full: false }))).toEqual([
      'Trips',
      'Work',
      'Work/Ideas',
      'work out',
    ]);
  });

  it('finds a nested label by its name or its path, and makes one by its path', () => {
    expect(read(labelOptions(some, 'ideas', { full: false }))).toEqual(['Work/Ideas']);
    expect(read(labelOptions(some, 'work/ideas', { full: false }))).toEqual(['Work/Ideas']);
    expect(labelOptions(some, 'work/plans', { full: true })).toEqual([
      { kind: 'create', name: 'plans', text: 'work/plans', full: true },
    ]);
  });

  it('stops at ten rows with the new one among them, unless told otherwise', () => {
    const many = tree(...Array.from({ length: 14 }, (_, i) => `label ${i + 1}`));
    expect(read(labelOptions(many, 'label', { full: false }))).toHaveLength(10);
    expect(read(labelOptions(many, 'label', { full: false })).at(-1)).toBe('+ label');
    expect(labelOptions(many, '', { full: false })).toHaveLength(10);
    expect(
      labelOptions(many, 'label', { full: false, max: Number.POSITIVE_INFINITY }),
    ).toHaveLength(15);
  });
});

describe('completedOptions', () => {
  const done = [
    { key: '1', text: 'Milk' },
    { key: '2', text: 'milk and bread' },
    { key: '3', text: 'Milk' },
    { key: '4', text: 'miles' },
    { key: '5', text: 'bread' },
  ];

  it('offers two different texts that start like the item', () => {
    expect(completedOptions(done, 'mil')).toEqual([
      { kind: 'item', key: '3', text: 'Milk', typed: 'mil' },
      { kind: 'item', key: '2', text: 'milk and bread', typed: 'mil' },
    ]);
    expect(completedOptions(done, 'Bread')).toHaveLength(1);
  });

  it('waits for two letters, and gives up past 45', () => {
    expect(completedOptions(done, 'm')).toEqual([]);
    const long = 'x'.repeat(46);
    expect(completedOptions([{ key: '1', text: long }], long)).toEqual([]);
    expect(completedOptions([{ key: '1', text: long }], long.slice(1))).toHaveLength(1);
  });
});

describe('the highlighted row', () => {
  const some = labelOptions(tree('Trips', 'Work', 'work out'), 'wor', { full: false });

  it('in the text stops at none between the last row and the first', () => {
    const walk = (delta: 1 | -1, steps: number) => {
      const seen: (number | null)[] = [];
      let at: number | null = null;
      for (let i = 0; i < steps; i++) {
        at = nextOption(some, at, delta, false);
        seen.push(at);
      }
      return seen;
    };
    expect(walk(1, 5)).toEqual([0, 1, 2, null, 0]);
    expect(nextOption(some, 0, -1, false)).toBeNull();
    expect(nextOption(some, null, -1, false)).toBeNull();
  });

  it('in the title goes round', () => {
    expect(nextOption(some, 2, 1, true)).toBe(0);
    expect(nextOption(some, 0, -1, true)).toBe(2);
  });

  it('passes over a new label there is no room for', () => {
    const full = labelOptions(tree('Work'), 'wor', { full: true });
    expect(nextOption(full, 0, 1, false)).toBeNull();
    expect(nextOption(full, 0, 1, true)).toBe(0);
    const none = labelOptions([], 'wor', { full: true });
    expect(nextOption(none, null, 1, true)).toBeNull();
  });

  it('starts in the title on the label of that name, or the first', () => {
    const options = labelOptions(tree('Homework', 'Work'), 'work', { full: false });
    expect(bestOption(options, 'WORK')).toBe(1);
    expect(bestOption(options, 'wor')).toBe(0);
  });
});
