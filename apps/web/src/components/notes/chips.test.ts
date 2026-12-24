import type { FullNote, Label } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import { chipLabels } from '../labels/LabelChips.js';
import { fitOnCard } from './ChipRow.js';
import { noteNameForTask } from './ReminderChip.js';

const label = (id: string, name: string, position: string, parentId: string | null = null) =>
  ({ id, name, position, parentId }) as Label;

describe('the chip row (CARD-16)', () => {
  it('shows up to three on a card, else two and how many more; all of them in the note', () => {
    expect(fitOnCard(['a', 'b', 'c'], true)).toEqual({ shown: ['a', 'b', 'c'], more: 0 });
    expect(fitOnCard(['a', 'b', 'c', 'd'], true)).toEqual({ shown: ['a', 'b'], more: 2 });
    expect(fitOnCard(['a', 'b', 'c', 'd'], false).shown).toHaveLength(4);
  });

  it('puts the labels A to Z, or as they stand in the drawer with the extras on', () => {
    const labels = [
      label('work', 'Work', 'a0'),
      label('client', 'Client', 'a0', 'work'),
      label('art', 'art', 'a1'),
      label('other', 'Other', 'a2'),
    ];
    const names = (extras: boolean) =>
      chipLabels(labels, ['work', 'art', 'client'], extras).map((l) => l.name);
    expect(names(false)).toEqual(['art', 'Client', 'Work']);
    expect(names(true)).toEqual(['Work', 'Client', 'art']);
  });

  it('names a note by its title, its text or what it holds, when its task goes', () => {
    const name = (over: Partial<FullNote>) =>
      noteNameForTask({ title: '', bodyHtml: '', items: [], attachments: [], ...over }, (k) => k);
    const media = (...kinds: string[]) =>
      ({ attachments: kinds.map((kind) => ({ kind })) }) as unknown as Partial<FullNote>;
    expect(name({ title: 'Buy bread', bodyHtml: '<p>rye</p>' })).toBe('Buy bread');
    expect(name({ bodyHtml: '<p>one</p><p>two</p>' })).toBe('one two');
    expect(name({ bodyHtml: `<p>${'a'.repeat(25)}</p>` })).toBe('a'.repeat(25));
    expect(name({ bodyHtml: `<p>${'a'.repeat(26)}</p>` })).toBe(`${'a'.repeat(22)}...`);
    expect(name(media('audio', 'image'))).toBe('photoNote');
    expect(name(media('audio', 'drawing'))).toBe('drawingNote');
    expect(name(media('audio'))).toBe('audioNote');
    expect(name({})).toBe('blankNote');
  });
});
