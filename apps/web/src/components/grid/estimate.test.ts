import type { FullNote } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import { estimateNoteHeight } from './estimate.js';

let seq = 0;
function note(over: Partial<FullNote>): FullNote {
  seq += 1;
  return {
    id: `01890000-0000-7000-8000-${String(seq).padStart(12, '0')}`,
    type: 'text',
    title: '',
    bodyHtml: '',
    hasLinks: false,
    items: [],
    labelIds: [],
    attachments: [],
    reminder: null,
    collaborators: [],
    role: 'owner',
    pinned: false,
    archived: false,
    isTemplate: false,
    locked: false,
    color: 'default',
    background: 'none',
    position: `a${seq}`,
    trashedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
    ...over,
  };
}

describe('estimateNoteHeight', () => {
  it('gives an empty note the placeholder height', () => {
    const h = estimateNoteHeight(note({}), 240);
    expect(h).toBeGreaterThan(100);
    expect(h).toBeLessThan(140);
  });

  it('grows with the amount of body text', () => {
    const short = estimateNoteHeight(note({ bodyHtml: '<p>hi</p>' }), 240);
    const long = estimateNoteHeight(note({ bodyHtml: `<p>${'word '.repeat(60)}</p>` }), 240);
    expect(long).toBeGreaterThan(short + 100);
  });

  it('counts each block as at least one line', () => {
    const fourBlocks = estimateNoteHeight(
      note({ bodyHtml: '<p>a</p><p>b</p><p>c</p><p>d</p>' }),
      240,
    );
    const sixBlocks = estimateNoteHeight(
      note({ bodyHtml: '<p>a</p><p>b</p><p>c</p><p>d</p><p>e</p><p>f</p>' }),
      240,
    );
    expect(sixBlocks).toBe(fourBlocks + 2 * 24);
  });

  it('stops where the card cuts the text: fourteen lines, or 400 characters', () => {
    const lines = (count: number) =>
      estimateNoteHeight(note({ bodyHtml: '<p>a</p>'.repeat(count) }), 240);
    expect(lines(14)).toBe(lines(13) + 24);
    // The fifteenth line is the "…", and there is no sixteenth.
    expect(lines(15)).toBe(lines(14) + 24);
    expect(lines(40)).toBe(lines(15));

    const words = (count: number, layout: 'grid' | 'list') =>
      estimateNoteHeight(
        note({ bodyHtml: `<p>${'x '.repeat(count)}</p>` }),
        240,
        undefined,
        layout,
      );
    expect(words(2000, 'grid')).toBe(words(200, 'grid'));
    expect(words(2000, 'list')).toBe(words(600, 'list'));
    expect(words(600, 'list')).toBeGreaterThan(words(600, 'grid'));
  });

  it('gives a line with nothing in it 18px', () => {
    const three = estimateNoteHeight(note({ bodyHtml: '<p>a</p><p>b</p><p>c</p>' }), 240);
    const blank = estimateNoteHeight(note({ bodyHtml: '<p>a</p><p>b</p><p></p><p>c</p>' }), 240);
    expect(blank).toBe(three + 18);
  });

  it('is wider-card aware: the same text needs fewer lines', () => {
    const text = note({ bodyHtml: `<p>${'word '.repeat(40)}</p>` });
    expect(estimateNoteHeight(text, 600)).toBeLessThan(estimateNoteHeight(text, 240));
  });

  it('adds a row per checklist item, ten in all, then a "…"', () => {
    const item = (i: number, checked = false) => ({
      id: `i${i}`,
      text: 'todo',
      html: '',
      checked,
      indent: 0 as const,
      position: `a${i}`,
    });
    const list = (open: number, done = 0) =>
      estimateNoteHeight(
        note({
          type: 'list',
          items: Array.from({ length: open + done }, (_, i) => item(i, i >= open)),
        }),
        240,
      );
    expect(list(4)).toBe(list(3) + 31);
    expect(list(11)).toBe(list(10) + 18);
    expect(list(20)).toBe(list(11));
    // Keep's own cards: 7 open and 6 done, then 10 open and 2 done.
    expect(list(7, 6)).toBe(list(7) + 40 + 3 * 31 + 18);
    expect(list(10, 2)).toBe(list(10) + 40);
  });

  const picture = (id: string, width: number, height: number) => ({
    id,
    kind: 'image' as const,
    mime: 'image/png',
    width,
    height,
    filename: null,
    photoAttachmentId: null,
    text: null,
    textStatus: null,
    hasThumb: true,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  });

  it('reserves space for images from their aspect ratio', () => {
    // Tall enough to stand over the card's least height by itself.
    const body = '<p>note with a picture</p><p>and a second line</p>';
    const without = estimateNoteHeight(note({ bodyHtml: body }), 240);
    const withImages = (...attachments: ReturnType<typeof picture>[]) =>
      estimateNoteHeight(note({ bodyHtml: body, attachments }), 240) - without;
    // 238px inside the card's borders, at 2:1.
    expect(withImages(picture('a1', 200, 100))).toBe(119);
    // Two share a row, so they take less room than either would alone.
    expect(withImages(picture('a1', 200, 100), picture('a2', 100, 100))).toBe(79);
  });

  it('gives a card that is only pictures no text or toolbar row', () => {
    const alone = (width: number, height: number) =>
      estimateNoteHeight(note({ attachments: [picture('a1', width, height)] }), 240);
    expect(alone(600, 400)).toBe(161);
    // Keep's floor: 60px inside the borders.
    expect(alone(1600, 120)).toBe(62);
  });

  it('gives the chips a row that wraps, as tall as Keep’s cards', () => {
    const names = new Map([
      ['a', 'Books'],
      ['b', 'Trips'],
      ['c', 'Work'],
      ['d', 'A label whose name runs along the card'],
    ]);
    const card = (labelIds: string[], over: Partial<FullNote> = {}) =>
      estimateNoteHeight(note({ title: 'x', bodyHtml: '<p>y</p>', labelIds, ...over }), 240, names);
    const plain = card([]);
    expect(card(['a'])).toBe(plain + 46);
    expect(card(['a', 'd'])).toBe(plain + 46 + 36);
    // Two of them and "+2" fit where four would not.
    expect(card(['a', 'b', 'c', 'd'])).toBeLessThanOrEqual(card(['a', 'd']));
  });

  it('leaves the folded completed items out, and counts a parent again over its ticked sub-item', () => {
    const items = ['bread', 'rye', 'milk'].map((text, i) => ({
      id: `i${i}`,
      text,
      html: '',
      checked: i === 1,
      indent: (i === 1 ? 1 : 0) as 0 | 1,
      position: `a${i}`,
    }));
    const list = (completedCollapsed: boolean) =>
      estimateNoteHeight(note({ type: 'list', items, completedCollapsed }), 240);
    // Under the heading: "bread" once more, faded, then "rye".
    expect(list(false)).toBe(list(true) + 2 * 31);
  });

  it('gives the link previews their rows, taller where the note is nothing else', () => {
    const previews = (count: number, bodyHtml: string) =>
      estimateNoteHeight(
        note({
          title: 'x',
          bodyHtml,
          linkPreviews: Array.from({ length: count }, (_, i) => ({
            url: `https://${i}.example/`,
            status: 'ok' as const,
            title: null,
            description: null,
            siteName: null,
            faviconUrl: null,
            imageUrl: null,
          })),
        }),
        240,
      );
    const words = (count: number) =>
      Array.from({ length: count }, (_, i) => `<p>https://${i}.example/</p>`).join('');
    expect(previews(1, '<p>y</p>')).toBe(previews(0, '<p>y</p>') + 57);
    expect(previews(5, '<p>y</p>')).toBe(previews(3, '<p>y</p>') + 32);
    // Keep's own card with a title and five links: 341px.
    expect(previews(5, words(5))).toBe(341);
  });
});
