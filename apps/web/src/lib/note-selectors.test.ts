import type { Attachment, FullNote, LinkPreview } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import {
  isLinksOnly,
  isPictureOnly,
  mergeNote,
  notePreviewUrls,
  noteThings,
  removeNote,
  selectArchived,
  selectBacklinks,
  selectBulkLabels,
  selectByLabels,
  selectHasTemplates,
  selectImageStack,
  selectLinkTargets,
  selectMain,
  selectReminders,
  selectSearch,
  selectSearchFacets,
  selectTemplates,
  selectTrashed,
  upsertNote,
} from './note-selectors.js';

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

describe('note selectors', () => {
  it('splits main view into pinned/others, excluding archived and trashed', () => {
    const notes = [
      note({ title: 'a', pinned: true }),
      note({ title: 'b' }),
      note({ title: 'c', archived: true }),
      note({ title: 'd', trashedAt: '2026-07-20T00:00:00.000Z' }),
    ];
    const { pinned, others } = selectMain(notes);
    expect(pinned.map((n) => n.title)).toEqual(['a']);
    expect(others.map((n) => n.title)).toEqual(['b']);
  });

  it('sorts by fractional position with id tiebreak', () => {
    const notes = [
      note({ title: 'later', position: 'a5' }),
      note({ title: 'first', position: 'a1' }),
      note({ title: 'mid', position: 'a3' }),
    ];
    expect(selectMain(notes).others.map((n) => n.title)).toEqual(['first', 'mid', 'later']);
  });

  it('selects archive flat and trash by recency', () => {
    const notes = [
      note({ title: 'arch', archived: true }),
      note({ title: 'old-trash', trashedAt: '2026-07-01T00:00:00.000Z' }),
      note({ title: 'new-trash', trashedAt: '2026-07-25T00:00:00.000Z' }),
    ];
    expect(selectArchived(notes).map((n) => n.title)).toEqual(['arch']);
    expect(selectTrashed(notes).map((n) => n.title)).toEqual(['new-trash', 'old-trash']);
  });

  it('orders by edit and creation date, newest first', () => {
    const notes = [
      note({
        title: 'stale',
        createdAt: '2026-06-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z',
      }),
      note({
        title: 'newborn',
        createdAt: '2026-07-30T00:00:00.000Z',
        updatedAt: '2026-07-30T00:00:00.000Z',
      }),
      note({
        title: 'revived',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-07-31T00:00:00.000Z',
      }),
    ];
    expect(selectMain(notes, 'edited').others.map((n) => n.title)).toEqual([
      'revived',
      'newborn',
      'stale',
    ]);
    expect(selectMain(notes, 'created').others.map((n) => n.title)).toEqual([
      'newborn',
      'stale',
      'revived',
    ]);
  });

  it('orders by title, ignoring case and accents, with untitled notes last', () => {
    const notes = [
      note({ title: 'zebra' }),
      note({ title: '' }),
      // Code-point order would drop 'Á' (U+00C1) past every lowercase letter.
      note({ title: 'Ábaco' }),
      note({ title: 'apple' }),
    ];
    expect(selectMain(notes, 'title').others.map((n) => n.title)).toEqual([
      'Ábaco',
      'apple',
      'zebra',
      '',
    ]);
  });

  it('keeps ties and the default in manual order', () => {
    const notes = [
      note({ title: 'second', position: 'a5' }),
      note({ title: 'first', position: 'a1' }),
    ];
    // Same timestamps on both: the fractional position breaks the tie.
    expect(selectMain(notes, 'edited').others.map((n) => n.title)).toEqual(['first', 'second']);
    expect(selectMain(notes).others.map((n) => n.title)).toEqual(['first', 'second']);
  });

  it('sorts the archive by preference too', () => {
    const notes = [
      note({ title: 'b', archived: true, position: 'a1' }),
      note({ title: 'a', archived: true, position: 'a9' }),
    ];
    expect(selectArchived(notes, 'title').map((n) => n.title)).toEqual(['a', 'b']);
    expect(selectArchived(notes).map((n) => n.title)).toEqual(['b', 'a']);
  });

  it('cache ops: upsert, merge, remove are immutable', () => {
    const a = note({ title: 'a' });
    const list = [a];
    const b = note({ title: 'b' });
    const withB = upsertNote(list, b);
    expect(withB).toHaveLength(2);
    expect(list).toHaveLength(1);

    const merged = mergeNote(withB, a.id, { title: 'a2' });
    expect(merged.find((n) => n.id === a.id)?.title).toBe('a2');
    expect(withB.find((n) => n.id === a.id)?.title).toBe('a');

    expect(removeNote(merged, a.id)).toHaveLength(1);
  });

  it("keeps a label's archived notes in their own section, as Keep's label view does", () => {
    const pinned = note({ labelIds: ['l1'], pinned: true });
    const other = note({ labelIds: ['l1'] });
    const archived = note({ labelIds: ['l1'], archived: true });
    const trashed = note({
      labelIds: ['l1'],
      archived: true,
      trashedAt: '2026-07-02T00:00:00.000Z',
    });
    const unlabelled = note({ archived: true });
    const s = selectByLabels([pinned, other, archived, trashed, unlabelled], ['l1']);
    expect(s.pinned.map((n) => n.id)).toEqual([pinned.id]);
    expect(s.others.map((n) => n.id)).toEqual([other.id]);
    expect(s.archived.map((n) => n.id)).toEqual([archived.id]);
  });

  it('splits bulk label state into fully applied and mixed', () => {
    const notes = [
      note({ labelIds: ['work', 'home'] }),
      note({ labelIds: ['work'] }),
      note({ labelIds: ['work', 'home', 'trip'] }),
    ];
    const { checked, mixed } = selectBulkLabels(notes);
    expect(checked).toEqual(['work']);
    expect(mixed.sort()).toEqual(['home', 'trip']);
  });

  it('counts a label once per note and reports none for an empty selection', () => {
    // A duplicated id in one note must not pass for "every note has it".
    const { checked, mixed } = selectBulkLabels([
      note({ labelIds: ['work', 'work'] }),
      note({ labelIds: [] }),
    ]);
    expect(checked).toEqual([]);
    expect(mixed).toEqual(['work']);
    expect(selectBulkLabels([])).toEqual({ checked: [], mixed: [] });
  });
});

describe('the Reminders page', () => {
  const reminder = (remindAt: string, more: Partial<NonNullable<FullNote['reminder']>> = {}) => ({
    remindAt,
    allDay: false,
    rrule: null,
    timezone: 'UTC',
    snoozedUntil: null,
    rangAt: null,
    done: false,
    completedAt: null,
    ...more,
  });

  it('goes by the time each one shows, those gone by first', () => {
    const later = note({ reminder: reminder('2026-12-28T10:00:00.000Z') });
    const gone = note({ reminder: reminder('2026-12-20T10:00:00.000Z', { done: true }) });
    // It rang on the 21st and shows that until it is marked as complete.
    const rang = note({
      reminder: reminder('2026-12-29T10:00:00.000Z', {
        rrule: 'FREQ=WEEKLY',
        rangAt: '2026-12-21T10:00:00.000Z',
      }),
    });
    const putOff = note({
      reminder: reminder('2026-12-19T10:00:00.000Z', { snoozedUntil: '2026-12-24T10:00:00.000Z' }),
    });
    expect(selectReminders([later, putOff, rang, gone])).toEqual([gone, rang, putOff, later]);
  });

  it('has no place for one marked as complete, nor for what is off the board', () => {
    const at = '2026-12-20T10:00:00.000Z';
    const over = note({ reminder: reminder(at, { done: true, completedAt: at }) });
    const trashed = note({ reminder: reminder(at), trashedAt: at });
    expect(selectReminders([over, trashed, note({})])).toEqual([]);
  });
});

describe('templates', () => {
  const tpl = (over: Partial<FullNote> = {}) => note({ isTemplate: true, ...over });

  it('takes templates out of every view but their own', () => {
    const shape = tpl({ title: 'shape' });
    const archivedShape = tpl({ title: 'archived shape', archived: true });
    const plain = note({ title: 'plain' });

    const notes = [shape, archivedShape, plain];
    expect(selectMain(notes).others.map((n) => n.title)).toEqual(['plain']);
    expect(selectArchived(notes)).toEqual([]);
    expect(
      selectTemplates(notes)
        .map((n) => n.title)
        .sort(),
    ).toEqual(['archived shape', 'shape']);
    expect(selectHasTemplates(notes)).toBe(true);
    expect(selectHasTemplates([plain])).toBe(false);
  });

  it('lets the trash outrank the shelf', () => {
    const trashedShape = tpl({ title: 'trashed shape', trashedAt: '2026-07-25T00:00:00.000Z' });
    expect(selectTemplates([trashedShape])).toEqual([]);
    expect(selectTrashed([trashedShape]).map((n) => n.title)).toEqual(['trashed shape']);
    expect(selectHasTemplates([trashedShape])).toBe(false);
  });

  it('never offers a template as a link target', () => {
    const shape = tpl({ title: 'shape' });
    const plain = note({ title: 'plain' });
    expect(selectLinkTargets([shape, plain], null, '').map((n) => n.title)).toEqual(['plain']);
  });
});

describe('note links', () => {
  const target = note({ title: 'Reforma' });
  const linkHtml = `<p>ver <a href="?note=${target.id}">Reforma</a></p>`;

  it('offers link targets by recency, never the note being written in', () => {
    const older = note({ title: 'Antiga', updatedAt: '2026-07-01T00:00:00.000Z' });
    const newer = note({ title: 'Recente', updatedAt: '2026-07-30T00:00:00.000Z' });
    const trashed = note({ title: 'Lixo', trashedAt: '2026-07-02T00:00:00.000Z' });
    const notes = [older, newer, trashed, target];

    const ids = selectLinkTargets(notes, target.id, '').map((n) => n.id);
    expect(ids).toEqual([newer.id, older.id]);
    expect(selectLinkTargets(notes, target.id, 'rec').map((n) => n.title)).toEqual(['Recente']);
  });

  it('finds the notes whose body links here, and only those', () => {
    const source = note({ bodyHtml: linkHtml });
    // Same id in the text, but not as a link: a note that merely mentions the
    // deep link is not a backlink.
    const mentions = note({ bodyHtml: `<p>?note=${target.id}</p>` });
    const otherLink = note({
      bodyHtml: '<p><a href="?note=01890000-0000-7000-8000-999999999999">x</a></p>',
    });
    const trashedSource = note({ bodyHtml: linkHtml, trashedAt: '2026-07-02T00:00:00.000Z' });
    const selfLink = { ...target, bodyHtml: linkHtml };

    const found = selectBacklinks(
      [source, mentions, otherLink, trashedSource, selfLink],
      target.id,
    );
    expect(found.map((n) => n.id)).toEqual([source.id]);
  });
});

describe('search facets', () => {
  it("offers only what the notes carry, as Keep's search screen does", () => {
    const facets = selectSearchFacets([
      note({ type: 'list', labelIds: ['l1'], color: 'mint' }),
      note({ hasLinks: true }),
      note({ archived: true, reminder: { kind: 'time' } as unknown as FullNote['reminder'] }),
      note({ trashedAt: '2026-07-02T00:00:00.000Z', color: 'coral', labelIds: ['l2'] }),
      note({ isTemplate: true, color: 'sand' }),
      note({ locked: true, color: 'storm', labelIds: ['l3'] }),
    ]);
    expect(facets.types).toEqual(['reminder', 'list', 'url']);
    expect([...facets.labelIds]).toEqual(['l1']);
    expect(facets.colors).toEqual(['default', 'mint']);
  });

  it('offers no colours while every note wears the default', () => {
    expect(selectSearchFacets([note({}), note({ type: 'list' })]).colors).toEqual([]);
  });

  it('counts a protected note once it is revealed', () => {
    const facets = selectSearchFacets([note({ locked: true, color: 'storm' })], true);
    expect(facets.colors).toEqual(['storm']);
  });
});

describe('Things', () => {
  const trip = note({ title: 'Viagem a Lisboa', bodyHtml: '<p>passagem aérea e hotel</p>' });
  const market = note({
    type: 'list',
    title: 'Lista do mercado',
    items: [
      { id: 'i1', text: 'Feijão', checked: false, indent: 0, position: 'a0' },
      { id: 'i2', text: 'Ovos', checked: false, indent: 0, position: 'a1' },
    ] as FullNote['items'],
  });
  const plain = note({ title: 'Reunião', bodyHtml: '<p>relatório do projeto</p>' });

  it('classifies title, body html and checklist items', () => {
    expect(noteThings(trip)).toEqual(['PLACES', 'TRAVEL']);
    expect(noteThings(market)).toEqual(['FOOD']);
    expect(noteThings(plain)).toEqual([]);
  });

  it('reads the text carried by an attachment (OCR, transcript) when there is one', () => {
    const photo = note({
      title: 'Foto',
      attachments: [
        { id: 'a1', kind: 'image', text: 'Café com pão de queijo', textStatus: 'done' },
      ] as unknown as FullNote['attachments'],
    });
    const memo = note({
      attachments: [
        { id: 'a2', kind: 'audio', text: 'filme novo no cinema', textStatus: 'done' },
      ] as unknown as FullNote['attachments'],
    });
    expect(noteThings(photo)).toEqual(['FOOD']);
    expect(noteThings(memo)).toEqual(['MOVIES']);
  });

  it('stays out of what somebody took it out of', () => {
    const out = { ...trip, hiddenThings: ['PLACES' as const] };
    expect(noteThings(out)).toEqual(['TRAVEL']);
    expect(selectSearchFacets([out]).things).toEqual(['TRAVEL']);
  });

  it('follows an edit: the edited note is a new object and is read again', () => {
    expect(noteThings(plain)).toEqual([]);
    const edited = { ...plain, bodyHtml: '<p>comprar pizza</p>' };
    expect(noteThings(edited)).toEqual(['FOOD']);
    expect(selectSearchFacets([edited, trip]).things).toEqual(['FOOD', 'PLACES', 'TRAVEL']);
  });

  it('offers a tile for each category with at least one live note, in Keep’s order', () => {
    const trashed = note({
      title: 'Playlist de música',
      trashedAt: '2026-07-02T00:00:00.000Z',
    });
    const locked = note({ locked: true, title: 'Filme' });
    const facets = selectSearchFacets([trip, market, plain, trashed, locked]);
    expect(facets.things).toEqual(['FOOD', 'PLACES', 'TRAVEL']);
    // A protected note says nothing while it is hidden, and counts once revealed.
    expect(selectSearchFacets([note({ locked: true, title: 'Filme' })], true).things).toEqual([
      'MOVIES',
    ]);
    expect(selectSearchFacets([plain]).things).toEqual([]);
  });

  it('a deleted note takes its tile with it', () => {
    expect(selectSearchFacets([trip, market]).things).toContain('TRAVEL');
    expect(selectSearchFacets([market]).things).not.toContain('TRAVEL');
  });

  it('filters the board to a category, alone or with the other filters', () => {
    const salad = note({
      title: 'Salada de frutas',
      bodyHtml: '<p>banana e morango</p>',
      color: 'mint',
    });
    const archivedPizza = note({ title: 'Pizza', archived: true });
    const all = [trip, market, plain, salad, archivedPizza];
    const ids = (r: ReturnType<typeof selectSearch>) => [
      ...r.active.map((n) => n.title),
      ...r.archived.map((n) => n.title),
    ];

    expect(ids(selectSearch(all, { q: '', thing: 'TRAVEL' })).sort()).toEqual(['Viagem a Lisboa']);
    expect(ids(selectSearch(all, { q: '', thing: 'FOOD' })).sort()).toEqual([
      'Lista do mercado',
      'Pizza',
      'Salada de frutas',
    ]);
    // Combined with text, colour and type.
    expect(ids(selectSearch(all, { q: 'salada', thing: 'FOOD' }))).toEqual(['Salada de frutas']);
    expect(ids(selectSearch(all, { q: 'lisboa', thing: 'FOOD' }))).toEqual([]);
    expect(ids(selectSearch(all, { q: '', thing: 'FOOD', color: 'mint' }))).toEqual([
      'Salada de frutas',
    ]);
    expect(ids(selectSearch(all, { q: '', thing: 'FOOD', type: 'list' }))).toEqual([
      'Lista do mercado',
    ]);
    // A category on its own is a search: nothing typed does not mean nothing shown.
    expect(selectSearch(all, { q: '', thing: 'MUSIC' })).toEqual({ active: [], archived: [] });
    // Operators in the box still apply.
    expect(ids(selectSearch(all, { q: 'is:archived', thing: 'FOOD' }))).toEqual(['Pizza']);
  });
});

describe('cards that are nothing but media or links', () => {
  const media = (...kinds: Attachment['kind'][]) =>
    kinds.map((kind, i) => ({ id: `m${i}`, kind, photoAttachmentId: null }) as Attachment);
  const person = { userId: 'u' } as FullNote['collaborators'][number];

  it('pictures alone, blank text and an owner of its own make a picture card (CARD-13)', () => {
    const pictures = { attachments: media('image', 'drawing') };
    expect(isPictureOnly(note({ ...pictures, bodyHtml: '<p></p>', collaborators: [person] }))).toBe(
      true,
    );
    const ordinary: Partial<FullNote>[] = [
      { attachments: [] },
      { attachments: media('image', 'audio') },
      { title: 'Beach' },
      { bodyHtml: '<p>sand</p>' },
      { labelIds: ['l1'] },
      { reminder: {} as FullNote['reminder'] },
      { collaborators: [person, person] },
      { locked: true },
    ];
    for (const over of ordinary) {
      expect(isPictureOnly(note({ ...pictures, ...over })), JSON.stringify(over)).toBe(false);
    }
  });

  it('a text that is only its previews’ addresses makes a links card (CARD-17)', () => {
    const url = (address: string) => ({ url: address }) as LinkPreview;
    const previews = [url('https://vite.dev/'), url('https://react.dev/')];
    const links = { bodyHtml: '<p>https://vite.dev/</p><p>https://react.dev/</p>' };
    expect(isLinksOnly(note({ ...links, title: 'Tools' }), previews)).toBe(true);
    expect(isLinksOnly(note(links), [])).toBe(false);
    // One of the two has no preview: its address is words like any other.
    expect(isLinksOnly(note(links), previews.slice(0, 1))).toBe(false);
    for (const over of [
      { labelIds: ['l1'] },
      { attachments: media('file') },
      { type: 'list' as const },
      { bodyHtml: `${links.bodyHtml}<p>and more</p>` },
    ]) {
      expect(isLinksOnly(note({ ...links, ...over }), previews), JSON.stringify(over)).toBe(false);
    }
  });

  it('previews the addresses of the text and the items but the removed ones', () => {
    const item = (text: string) => ({ text }) as FullNote['items'][number];
    const urls = notePreviewUrls(
      note({
        type: 'list',
        bodyHtml: '<p>see https://a.example/x</p>',
        items: [item('https://b.example/'), item('https://a.example/x'), item('no link')],
        hiddenLinks: ['https://b.example/'],
      }),
    );
    expect(urls).toEqual(['https://a.example/x']);
  });
});

describe('selectImageStack', () => {
  const attachment = (id: string, over: Partial<Attachment> = {}): Attachment => ({
    id,
    kind: 'image',
    mime: 'image/png',
    width: 10,
    height: 10,
    filename: null,
    hasThumb: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    photoAttachmentId: null,
    text: null,
    textStatus: null,
    ...over,
  });
  const ids = (list: Attachment[]) => list.map((a) => a.id);

  it('hides the photo a drawing was drawn over, and keeps the drawing', () => {
    const stack = selectImageStack([
      attachment('photo'),
      attachment('drawing', { kind: 'drawing', photoAttachmentId: 'photo' }),
      attachment('other'),
    ]);
    expect(ids(stack)).toEqual(['drawing', 'other']);
  });

  it('puts the drawing in the place of the photo it was drawn over, as Keep does', () => {
    const stack = selectImageStack([
      attachment('photo'),
      attachment('other'),
      attachment('drawing', { kind: 'drawing', photoAttachmentId: 'photo' }),
    ]);
    expect(ids(stack)).toEqual(['drawing', 'other']);
  });

  it('brings the photo back once the drawing is gone', () => {
    const photo = attachment('photo');
    const drawing = attachment('drawing', { kind: 'drawing', photoAttachmentId: 'photo' });
    expect(ids(selectImageStack([photo, drawing]))).toEqual(['drawing']);
    expect(ids(selectImageStack([photo]))).toEqual(['photo']);
  });

  it('only hides the photo its own drawing points at', () => {
    const stack = selectImageStack([
      attachment('a'),
      attachment('b'),
      attachment('drawing', { kind: 'drawing', photoAttachmentId: 'b' }),
    ]);
    expect(ids(stack)).toEqual(['a', 'drawing']);
  });

  it('keeps a drawing with no background, in order', () => {
    const stack = selectImageStack([
      attachment('d1', { kind: 'drawing' }),
      attachment('i1'),
      attachment('d2', { kind: 'drawing' }),
    ]);
    expect(ids(stack)).toEqual(['d1', 'i1', 'd2']);
  });

  it('leaves audio and files out of the stack', () => {
    const stack = selectImageStack([
      attachment('voice', { kind: 'audio', mime: 'audio/webm' }),
      attachment('doc', { kind: 'file', mime: 'application/pdf', filename: 'a.pdf' }),
      attachment('photo'),
    ]);
    expect(ids(stack)).toEqual(['photo']);
  });
});
