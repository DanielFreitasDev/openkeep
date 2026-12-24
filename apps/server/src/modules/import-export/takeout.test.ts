import { LIMITS } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import { parseKeepSharees, parseTakeoutNote } from './takeout.js';

describe('parseTakeoutNote', () => {
  it('parses a text note with metadata', () => {
    const parsed = parseTakeoutNote({
      title: 'Groceries',
      textContent: 'milk\nbread',
      color: 'RED',
      isPinned: true,
      isArchived: false,
      isTrashed: false,
      labels: [{ name: 'Home' }, { name: 'Home' }, { name: '' }],
      userEditedTimestampUsec: 1721995200000000,
      createdTimestampUsec: 1721908800000000,
    });
    expect(parsed).toMatchObject({
      type: 'text',
      title: 'Groceries',
      bodyText: 'milk\nbread',
      color: 'coral',
      pinned: true,
      labels: ['Home'],
    });
    expect(parsed?.createdAt?.toISOString()).toBe('2024-07-25T12:00:00.000Z');
    expect(parsed?.fingerprint).toHaveLength(64);
  });

  it('parses a list note with checked state', () => {
    const parsed = parseTakeoutNote({
      title: 'Packing',
      listContent: [
        { text: 'passport', isChecked: true },
        { text: 'socks', isChecked: false },
      ],
      color: 'TEAL',
    });
    expect(parsed?.type).toBe('list');
    expect(parsed?.items).toEqual([
      { text: 'passport', checked: true },
      { text: 'socks', checked: false },
    ]);
    expect(parsed?.color).toBe('sage');
  });

  it("keeps a list item's formatting from Takeout's textHtml, with text as its projection", () => {
    const parsed = parseTakeoutNote({
      title: 'Formatted',
      createdTimestampUsec: 7,
      listContent: [
        {
          text: 'Milk and eggs now',
          textHtml: '<p dir="ltr"><b>Milk</b> and <i>eggs</i> <u>now</u></p>',
          isChecked: false,
        },
        { text: 'Weekend', textHtml: '<h1 dir="ltr">Weekend</h1>', isChecked: true },
        { text: 'plain', textHtml: '<p dir="ltr">plain</p>', isChecked: false },
        { text: 'no html', isChecked: false },
        { text: 'unsafe', textHtml: '<script>alert(1)</script><b>unsafe</b>', isChecked: false },
      ],
    });
    expect(parsed?.items).toEqual([
      {
        text: 'Milk and eggs now',
        html: '<p><strong>Milk</strong> and <em>eggs</em> <u>now</u></p>',
        checked: false,
      },
      { text: 'Weekend', html: '<h1>Weekend</h1>', checked: true },
      { text: 'plain', checked: false },
      { text: 'no html', checked: false },
      { text: 'unsafe', html: '<p><strong>unsafe</strong></p>', checked: false },
    ]);
    // The formatting does not change the note's identity: an earlier import
    // that ignored it is still recognised.
    const unformatted = parseTakeoutNote({
      title: 'Formatted',
      createdTimestampUsec: 7,
      listContent: [
        { text: 'Milk and eggs now', isChecked: false },
        { text: 'Weekend', isChecked: true },
        { text: 'plain', isChecked: false },
        { text: 'no html', isChecked: false },
        { text: 'unsafe', isChecked: false },
      ],
    });
    expect(parsed?.fingerprint).toBe(unformatted?.fingerprint);
  });

  it('maps every Takeout color and defaults unknowns', () => {
    expect(parseTakeoutNote({ textContent: 'x', color: 'GRAY' })?.color).toBe('chalk');
    expect(parseTakeoutNote({ textContent: 'x', color: 'CERULEAN' })?.color).toBe('storm');
    expect(parseTakeoutNote({ textContent: 'x', color: 'HOTPINK' })?.color).toBe('default');
  });

  it('produces identical fingerprints for identical notes (idempotent re-import)', () => {
    const a = parseTakeoutNote({ title: 'Same', textContent: 'body', createdTimestampUsec: 5 });
    const b = parseTakeoutNote({ title: 'Same', textContent: 'body', createdTimestampUsec: 5 });
    const c = parseTakeoutNote({ title: 'Same', textContent: 'other', createdTimestampUsec: 5 });
    expect(a?.fingerprint).toBe(b?.fingerprint);
    expect(a?.fingerprint).not.toBe(c?.fingerprint);
  });

  it('rejects non-note payloads', () => {
    expect(parseTakeoutNote(null)).toBeNull();
    expect(parseTakeoutNote({ some: 'random json' })).toBeNull();
    expect(parseTakeoutNote('string')).toBeNull();
  });

  it('flags notes that had collaborators, ignoring the owner entry', () => {
    const solo = parseTakeoutNote({
      textContent: 'mine',
      sharees: [{ email: 'me@example.com', isOwner: true, type: 'USER' }],
    });
    const shared = parseTakeoutNote({
      textContent: 'ours',
      sharees: [
        { email: 'me@example.com', isOwner: true, type: 'USER' },
        { email: 'other@example.com', type: 'USER' },
      ],
    });
    expect(parseTakeoutNote({ textContent: 'x' })?.wasShared).toBe(false);
    expect(solo?.wasShared).toBe(false);
    expect(shared?.wasShared).toBe(true);
  });

  it('records attachment references', () => {
    const parsed = parseTakeoutNote({
      title: 'Pic',
      textContent: '',
      attachments: [{ filePath: 'photos/img1.png', mimetype: 'image/png' }],
    });
    expect(parsed?.attachmentPaths).toEqual([
      { filePath: 'photos/img1.png', mimetype: 'image/png' },
    ]);
  });

  it('keeps the sharees as normalized emails, without the owner, repeats or junk', () => {
    const parsed = parseTakeoutNote({
      textContent: 'ours',
      sharees: [
        { email: 'Me@Example.com', isOwner: true, type: 'USER' },
        { email: '  Ana@Example.com ', type: 'USER' },
        { email: 'ana@example.com', type: 'USER' },
        { email: 'bob@example.com' },
        { email: 'nope', type: 'USER' },
        { email: 42 },
        { type: 'USER' },
        null,
        'text',
      ],
    });
    expect(parsed?.sharees).toEqual([
      { email: 'ana@example.com', type: 'USER' },
      { email: 'bob@example.com', type: null },
    ]);
    expect(parsed?.wasShared).toBe(true);
  });

  it('survives sharees that are not a list', () => {
    expect(parseTakeoutNote({ textContent: 'x', sharees: { email: 'a@b.co' } })?.sharees).toEqual(
      [],
    );
    expect(parseTakeoutNote({ textContent: 'x', sharees: 'a@b.co' })?.wasShared).toBe(false);
  });

  it('caps the sharees at what a note can hold as collaborators', () => {
    const sharees = Array.from({ length: 60 }, (_, i) => ({ email: `p${i}@example.com` }));
    expect(parseTakeoutNote({ textContent: 'x', sharees })?.sharees).toHaveLength(
      LIMITS.collaboratorsPerNoteMax,
    );
    expect(parseKeepSharees(['a@example.com', 'broken'])).toEqual([
      { email: 'a@example.com', type: null },
    ]);
  });

  it('keeps what Keep recorded for each WEBLINK annotation', () => {
    const parsed = parseTakeoutNote({
      textContent: 'see https://example.com/post#top',
      annotations: [
        {
          source: 'WEBLINK',
          url: 'https://example.com/post#top',
          title: '  A   post\n about things ',
          description: 'Nice  text',
          imageUrl: 'https://cdn.example.com/p.png',
        },
        {
          source: 'WEBLINK',
          url: 'https://other.example.com/',
          title: 'Other',
          image: { url: 'https://cdn.example.com/o.jpg' },
        },
        {
          source: 'WEBLINK',
          url: 'https://thumb.example.com/',
          thumbnailUrl: 'https://cdn.example.com/t.jpg',
        },
      ],
    });
    expect(parsed?.links).toEqual([
      {
        // Normalized the way the cache keys it: no fragment.
        url: 'https://example.com/post',
        title: 'A post about things',
        description: 'Nice text',
        imageUrl: 'https://cdn.example.com/p.png',
      },
      {
        url: 'https://other.example.com/',
        title: 'Other',
        description: null,
        imageUrl: 'https://cdn.example.com/o.jpg',
      },
      {
        url: 'https://thumb.example.com/',
        title: null,
        description: null,
        imageUrl: 'https://cdn.example.com/t.jpg',
      },
    ]);
  });

  it('ignores annotations that are malformed, empty, unsafe or not links', () => {
    const parsed = parseTakeoutNote({
      textContent: 'x',
      annotations: [
        null,
        5,
        'WEBLINK',
        {},
        { source: 'WEBLINK' },
        { source: 'WEBLINK', url: 'not a url', title: 'x' },
        { source: 'WEBLINK', url: 'javascript:alert(1)', title: 'x' },
        { source: 'WEBLINK', url: 'ftp://example.com/', title: 'x' },
        { source: 'WEBLINK', url: 'https://example.com/only-a-url' },
        { source: 'WEBLINK', url: 'https://example.com/numbers', title: 7, description: {} },
        { source: 'TASK_ASSIST', url: 'https://example.com/other-kind', title: 'x' },
        { source: 'WEBLINK', url: `https://example.com/${'a'.repeat(3000)}`, title: 'too long' },
        {
          source: 'WEBLINK',
          url: 'https://example.com/bad-image',
          title: 'ok',
          imageUrl: 'javascript:1',
          image: 5,
        },
      ],
    });
    expect(parsed?.links).toEqual([
      { url: 'https://example.com/bad-image', title: 'ok', description: null, imageUrl: null },
    ]);
    for (const annotations of ['x', 7, {}, null, undefined]) {
      expect(parseTakeoutNote({ textContent: 'x', annotations })?.links).toEqual([]);
    }
  });

  it('caps and de-duplicates annotations, and trims their text', () => {
    const many = Array.from({ length: 100 }, (_, i) => ({
      source: 'WEBLINK',
      url: `https://example.com/${i}`,
      title: `t${i}`,
    }));
    expect(parseTakeoutNote({ textContent: 'x', annotations: many })?.links).toHaveLength(20);
    const dup = parseTakeoutNote({
      textContent: 'x',
      annotations: [
        { source: 'WEBLINK', url: 'https://example.com/a', title: 'first' },
        { source: 'WEBLINK', url: 'https://example.com/a#frag', title: 'second' },
        { source: 'WEBLINK', url: 'https://example.com/long', title: 'y'.repeat(1000) },
      ],
    });
    expect(dup?.links.map((l) => l.title)).toEqual(['first', 'y'.repeat(300)]);
  });
});
