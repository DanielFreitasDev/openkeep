// @vitest-environment happy-dom
import { contentHash } from '@openkeep/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAckedDraftFields,
  clearAllDrafts,
  clearDraftItems,
  dropDraftFields,
  dropUnmade,
  listNoteDraftIds,
  listUnmadeIds,
  markRefusedRow,
  patchUnmade,
  readNoteDraft,
  readUnmade,
  refusedRows,
  removeNoteDraft,
  saveNoteDraftFields,
  saveNoteDraftItems,
  saveUnmade,
} from './drafts.js';
import { PAGE } from './page.js';

const NOTE_ID = '01920000-0000-7000-8000-000000000001';
const unmade = (id: string) => ({
  note: {
    ...{ id, type: 'text' as const, title: id, bodyHtml: '', items: [], pinned: false },
    ...{ color: 'default' as const, background: 'none' as const },
  },
  ...{ labelIds: [], reminder: null, invites: [] },
});

describe('drafts', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('mirrors fields, each with its time and its page, and merges patches', () => {
    saveNoteDraftFields(NOTE_ID, { title: 'a' });
    vi.setSystemTime(1_000_500);
    saveNoteDraftFields(NOTE_ID, { bodyHtml: '<p>b</p>' });

    const draft = readNoteDraft(NOTE_ID);
    expect(draft?.fields.title).toEqual({ value: 'a', at: 1_000_000, page: PAGE });
    expect(draft?.fields.bodyHtml).toEqual({ value: '<p>b</p>', at: 1_000_500, page: PAGE });
  });

  it('ignores non-content fields', () => {
    saveNoteDraftFields(NOTE_ID, { pinned: true, title: 'x' });
    expect(Object.keys(readNoteDraft(NOTE_ID)?.fields ?? {})).toEqual(['title']);
  });

  it('clears acked fields and drops the entry when empty', () => {
    saveNoteDraftFields(NOTE_ID, { title: 'a', bodyHtml: '<p>b</p>' });
    clearAckedDraftFields(NOTE_ID, { title: 'a', bodyHtml: '<p>b</p>' }, 1_000_000);
    expect(readNoteDraft(NOTE_ID)).toBeNull();
    expect(listNoteDraftIds()).toEqual([]);
  });

  it('keeps a field typed after the send with a different value', () => {
    saveNoteDraftFields(NOTE_ID, { title: 'a' });
    const sentAt = 1_000_100;
    vi.setSystemTime(1_000_200);
    saveNoteDraftFields(NOTE_ID, { title: 'ab' });

    // Ack for the older "a" arrives — "ab" is still unsaved and must survive.
    clearAckedDraftFields(NOTE_ID, { title: 'a' }, sentAt);
    expect(readNoteDraft(NOTE_ID)?.fields.title?.value).toBe('ab');

    // Ack for "ab" clears it even though the clock says it was typed later.
    clearAckedDraftFields(NOTE_ID, { title: 'ab' }, sentAt);
    expect(readNoteDraft(NOTE_ID)).toBeNull();
  });

  it('only clears fields present in the acked patch', () => {
    saveNoteDraftFields(NOTE_ID, { title: 'a', bodyHtml: '<p>b</p>' });
    clearAckedDraftFields(NOTE_ID, { title: 'a' }, 1_000_000);
    const draft = readNoteDraft(NOTE_ID);
    expect(draft?.fields.title).toBeUndefined();
    expect(draft?.fields.bodyHtml?.value).toBe('<p>b</p>');
  });

  it('stores checklist rows alongside fields and clears them independently', () => {
    const rows = [
      { id: null, key: 'k1', text: 'milk', checked: false, indent: 0 as const, position: 'a' },
    ];
    saveNoteDraftFields(NOTE_ID, { title: 'list' });
    saveNoteDraftItems(NOTE_ID, rows);
    expect(readNoteDraft(NOTE_ID)?.items).toMatchObject({ rows, page: PAGE });

    clearDraftItems(NOTE_ID);
    const draft = readNoteDraft(NOTE_ID);
    expect(draft?.items).toBeUndefined();
    expect(draft?.fields.title?.value).toBe('list');

    clearAckedDraftFields(NOTE_ID, { title: 'list' }, Date.now());
    expect(readNoteDraft(NOTE_ID)).toBeNull();
  });

  it('expires entries after 7 days', () => {
    saveNoteDraftFields(NOTE_ID, { title: 'old' });
    vi.setSystemTime(1_000_000 + 7 * 24 * 3600 * 1000 + 1);
    expect(readNoteDraft(NOTE_ID)).toBeNull();
  });

  it('survives malformed stored JSON', () => {
    localStorage.setItem(`openkeep:draft:note:${NOTE_ID}`, '{nope');
    expect(readNoteDraft(NOTE_ID)).toBeNull();
    expect(() => saveNoteDraftFields(NOTE_ID, { title: 'x' })).not.toThrow();
    expect(readNoteDraft(NOTE_ID)?.fields.title?.value).toBe('x');
  });

  it('keeps every note still to be made, the one an earlier version left included', () => {
    saveUnmade(unmade('first'));
    saveUnmade(unmade('second'));
    const old = { ...unmade('old'), invites: ['ana@example.com'], savedAt: Date.now() };
    localStorage.setItem('openkeep:draft:composer', JSON.stringify(old));
    expect(listUnmadeIds().sort()).toEqual(['first', 'old', 'second']);
    expect(readUnmade('old')?.invites).toEqual([
      { email: 'ana@example.com', role: 'collaborator' },
    ]);
    dropUnmade('second');
    expect(listUnmadeIds().sort()).toEqual(['first', 'old']);
    expect(readUnmade('first')?.note.title).toBe('first');
    vi.setSystemTime(1_000_000 + 7 * 24 * 3600 * 1000 + 1);
    expect(readUnmade('first')).toBeNull();
  });

  it('forgets a note once it is made and has been given all it was owed', () => {
    const reminder = { remindAt: '2026-12-24T11:00:00.000Z', timezone: 'UTC' };
    saveUnmade({ ...unmade('n'), labelIds: ['L'], reminder });
    patchUnmade('n', { made: true });
    patchUnmade('n', { labelsQueued: true });
    expect(readUnmade('n')).toMatchObject({ made: true, reminder });
    patchUnmade('n', { reminder: null });
    expect(readUnmade('n')).toBeNull();
    // One that is not made is itself what is owed.
    saveUnmade(unmade('n'));
    patchUnmade('n', { archived: true });
    expect(readUnmade('n')).toMatchObject({ archived: true });
    patchUnmade('n', { made: true });
    expect(readUnmade('n')).toBeNull();
  });

  it('remembers which rows the server would not make, until they are deleted', () => {
    const row = (key: string, id: string | null = key) => ({
      ...{ id, key, text: key, html: '', checked: false, indent: 0 as const, position: key },
    });
    const mirror = () => readNoteDraft(NOTE_ID)?.items;
    saveNoteDraftItems(NOTE_ID, [row('a'), row('b'), row('c')]);
    markRefusedRow(NOTE_ID, 'b', { unmade: true });
    markRefusedRow(NOTE_ID, 'c');
    // The list has them all by their ids, once it is opened again.
    saveNoteDraftItems(NOTE_ID, [row('a'), row('b'), row('c')]);
    expect(mirror()?.rows.map((r) => r.id)).toEqual(['a', null, 'c']);
    expect(refusedRows(NOTE_ID).map((r) => r.key)).toEqual(['b', 'c']);
    saveNoteDraftItems(NOTE_ID, [row('a'), row('c')]);
    expect(mirror()?.refused).toEqual(['c']);
  });

  it('removeNoteDraft deletes everything for the note', () => {
    saveNoteDraftFields(NOTE_ID, { title: 'a' });
    saveNoteDraftItems(NOTE_ID, []);
    removeNoteDraft(NOTE_ID);
    expect(readNoteDraft(NOTE_ID)).toBeNull();
  });

  describe('bases (DECISIONS #63)', () => {
    it('records the server version a field was first edited on, and keeps it', () => {
      saveNoteDraftFields(NOTE_ID, { title: 'a' }, { title: 'server' });
      saveNoteDraftFields(NOTE_ID, { title: 'ab' }, { title: 'a' });
      expect(readNoteDraft(NOTE_ID)?.fields.title).toMatchObject({
        value: 'ab',
        base: contentHash('server'),
      });
    });

    it('moves the base to the acked value when the field was typed again since', () => {
      saveNoteDraftFields(NOTE_ID, { title: 'a' }, { title: 'server' });
      vi.setSystemTime(2_000_000);
      saveNoteDraftFields(NOTE_ID, { title: 'ab' });
      clearAckedDraftFields(NOTE_ID, { title: 'a' }, 1_500_000, { title: 'a' });
      expect(readNoteDraft(NOTE_ID)?.fields.title).toMatchObject({
        value: 'ab',
        base: contentHash('a'),
        baseText: 'a',
      });
    });

    it('drops fields a conflict already filed in version history', () => {
      saveNoteDraftFields(
        NOTE_ID,
        { title: 't', bodyHtml: '<p>b</p>' },
        { title: '', bodyHtml: '' },
      );
      dropDraftFields(NOTE_ID, ['bodyHtml']);
      expect(Object.keys(readNoteDraft(NOTE_ID)?.fields ?? {})).toEqual(['title']);
      dropDraftFields(NOTE_ID, ['title']);
      expect(readNoteDraft(NOTE_ID)).toBeNull();
    });

    it('clearAllDrafts removes every mirror and nothing else', () => {
      saveNoteDraftFields(NOTE_ID, { title: 'x' });
      saveUnmade(unmade(NOTE_ID));
      localStorage.setItem('openkeep-theme', 'dark');
      clearAllDrafts();
      expect(listNoteDraftIds()).toEqual([]);
      expect(listUnmadeIds()).toEqual([]);
      expect(localStorage.getItem('openkeep-theme')).toBe('dark');
    });
  });
});
