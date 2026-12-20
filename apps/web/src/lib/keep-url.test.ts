import { defaultStringifySearch } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import {
  hasNote,
  noteKindInHash,
  openNoteIdAt,
  parseSearchSegment,
  searchFragment,
  toExternal,
  toInternal,
  withoutNote,
} from './keep-url.js';

const ID = '0195e5f0-1111-7222-8333-444455556666';

/** An address as the browser reports it. */
function at(url: string) {
  const u = new URL(url, 'http://x');
  return { pathname: u.pathname, search: u.search, hash: u.hash };
}
const internalOf = (url: string, base?: string) => toInternal(at(url), base);
const externalOf = (href: string, noteKind?: 'NOTE' | 'LIST') =>
  toExternal(href, { noteKind: () => noteKind });

describe('toExternal', () => {
  it('writes every shell view the way Keep does', () => {
    expect(externalOf('/').href).toBe('/#home');
    expect(externalOf('/reminders').href).toBe('/#reminders');
    expect(externalOf('/archive').href).toBe('/#archive');
    expect(externalOf('/trash').href).toBe('/#trash');
    expect(externalOf('/templates').href).toBe('/#templates');
    expect(externalOf('/label/okp-teste').href).toBe('/#label/okp-teste');
    expect(externalOf('/search').href).toBe('/#search');
  });

  it('keeps pages that are not shell views where they are', () => {
    for (const href of ['/login?redirect=%2F', '/s/abc123', '/oauth/consent?x=1', '/share']) {
      expect(externalOf(href)).toEqual({ href });
    }
  });

  it('writes a search as Keep does', () => {
    expect(externalOf('/search?q=queijo').href).toBe('/#search/text%253Dqueijo');
    expect(externalOf('/search?type=reminder').href).toBe('/#search/reminder');
    expect(externalOf('/search?type=list').href).toBe('/#search/list');
    expect(externalOf('/search?type=image').href).toBe('/#search/image');
  });

  it('writes an open note as NOTE or LIST with the view underneath as its base', () => {
    expect(externalOf(`/?note=${ID}`)).toEqual({ href: `/#NOTE/${ID}`, base: '/' });
    expect(externalOf(`/archive?note=${ID}`, 'LIST')).toEqual({
      href: `/#LIST/${ID}`,
      base: '/archive',
    });
    expect(externalOf(`/label/Work/Clients?note=${ID}`).base).toBe('/label/Work/Clients');
    expect(externalOf(`/search?q=milk&note=${ID}`).base).toBe('/search?q=milk');
  });

  it('keeps what is not a view in the query string', () => {
    expect(externalOf(`/?note=${ID}&new=true`).href).toBe(`/?new=true#NOTE/${ID}`);
    expect(externalOf('/?drawing=new').href).toBe('/?drawing=new#home');
    expect(externalOf(`/archive?note=${ID}&viewer=${ID}`).href).toBe(`/?viewer=${ID}#NOTE/${ID}`);
  });

  it('puts the account index in front', () => {
    expect(toExternal('/archive', { prefix: '/u/0' }).href).toBe('/u/0/#archive');
    expect(toExternal('/login', { prefix: '/u/0' }).href).toBe('/login');
  });

  it('leaves an unknown fragment alone', () => {
    expect(externalOf('/#whatever').href).toBe('/#whatever');
  });
});

describe('toInternal', () => {
  it('reads every view back', () => {
    expect(internalOf('/#home').href).toBe('/');
    expect(internalOf('/').href).toBe('/');
    expect(internalOf('/#reminders').href).toBe('/reminders');
    expect(internalOf('/#archive').href).toBe('/archive');
    expect(internalOf('/#trash').href).toBe('/trash');
    expect(internalOf('/#label/okp-teste').href).toBe('/label/okp-teste');
    expect(internalOf('/#search').href).toBe('/search');
    expect(internalOf('/#search/text%253Dqueijo').href).toBe('/search?q=queijo');
    expect(internalOf('/#search/text%3Dqueijo').href).toBe('/search?q=queijo');
    expect(internalOf('/#search/reminder').href).toBe('/search?type=reminder');
    expect(internalOf('/#search/list').href).toBe('/search?type=list');
    expect(internalOf('/#search/image').href).toBe('/search?type=image');
  });

  it('opens a typed note over Notes, and over its own view when it has a base', () => {
    expect(internalOf(`/#NOTE/${ID}`).href).toBe(`/?note=${ID}`);
    expect(internalOf(`/#LIST/${ID}`).href).toBe(`/?note=${ID}`);
    expect(internalOf(`/#NOTE/${ID}`, '/archive').href).toBe(`/archive?note=${ID}`);
    expect(internalOf(`/#NOTE/${ID}`, '/search?q=milk').href).toBe(`/search?q=milk&note=${ID}`);
    // A base that is not a view is not trusted.
    expect(internalOf(`/#NOTE/${ID}`, '/login').href).toBe(`/?note=${ID}`);
  });

  it('accepts the account index', () => {
    expect(internalOf('/u/0/#home').href).toBe('/');
    expect(internalOf('/u/0/').href).toBe('/');
    expect(internalOf('/u/12/#archive').href).toBe('/archive');
    expect(internalOf(`/u/0/#NOTE/${ID}`).href).toBe(`/?note=${ID}`);
  });

  it('shows Notes for an unknown fragment and keeps it, without a legacy rewrite', () => {
    const r = internalOf('/#nonsense');
    expect(r.href).toBe('/#nonsense');
    expect(r.legacy).toBe(false);
    expect(internalOf('/#label').href).toBe('/#label');
    expect(internalOf('/#NOTE/').href).toBe('/#NOTE/');
    expect(internalOf('/#NOTE/a/b').href).toBe('/#NOTE/a/b');
  });

  it('treats a search it does not understand as the bare search screen', () => {
    expect(internalOf('/#search/categories%253DNOPE').href).toBe('/search');
    expect(internalOf('/#search/type%3Dnope').href).toBe('/search');
    expect(internalOf('/#search/nope').href).toBe('/search');
  });

  it('leaves other pages alone', () => {
    expect(internalOf('/login?redirect=%2Farchive').href).toBe('/login?redirect=%2Farchive');
    expect(internalOf('/s/abc#x').href).toBe('/s/abc#x');
  });

  it('rewrites the old OpenKeep addresses and says so', () => {
    expect(internalOf(`/?note=${ID}`)).toMatchObject({ href: `/?note=${ID}`, legacy: true });
    expect(internalOf(`/archive?note=${ID}`)).toMatchObject({
      href: `/archive?note=${ID}`,
      legacy: true,
    });
    expect(internalOf('/label/Work/Clients')).toMatchObject({
      href: '/label/Work/Clients',
      legacy: true,
    });
    expect(internalOf('/search?q=milk&type=list')).toMatchObject({ legacy: true });
    expect(internalOf('/reminders').legacy).toBe(true);
    expect(internalOf('/u/0/archive').legacy).toBe(true);
    expect(internalOf('/').legacy).toBe(false);
    expect(internalOf('/#archive').legacy).toBe(false);
  });

  it('keeps the launcher parameters (app shortcuts) on the home view', () => {
    expect(internalOf('/?compose=text')).toMatchObject({ href: '/?compose=text', legacy: false });
    expect(internalOf('/?drawing=new#home').href).toBe('/?drawing=new');
    expect(internalOf(`/?new=true#NOTE/${ID}`).href).toBe(`/?new=true&note=${ID}`);
  });

  it('a fragment note wins over a stale query note', () => {
    expect(internalOf(`/?note=other#NOTE/${ID}`).href).toBe(`/?note=${ID}`);
  });
});

describe('round trips', () => {
  const NAMES = [
    'Work/Clients/ACME',
    'Café com leite',
    'a b',
    'ação/ônibus',
    '100%',
    'q&a=b',
    'hash#tag',
    'ques?tion',
    '日本語',
  ];

  it.each(NAMES)('label %s', (name) => {
    // The router writes label paths with its own encoding: whitespace and
    // non-ASCII percent-encoded, the delimiters escaped by the splat.
    const path = name
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    const internal = `/label/${path}`;
    const ext = externalOf(internal).href;
    expect(ext).toBe(`/#label/${path}`);
    expect(internalOf(ext).href).toBe(internal);
    // And with a note open over it.
    const open = externalOf(`${internal}?note=${ID}`);
    expect(open.base).toBe(internal);
    expect(internalOf(open.href, open.base).href).toBe(`${internal}?note=${ID}`);
  });

  it('a label typed with raw non-ASCII reads as the router writes it', () => {
    expect(internalOf('/#label/Café com leite').href).toBe('/label/Caf%C3%A9%20com%20leite');
  });

  const QUERIES = [
    'queijo',
    'queijo fresco',
    'ação & reação',
    '100% = tudo',
    'a=b&c=d',
    '#hash ?x',
    'label:Work/Clients -is:pinned',
    '"quoted phrase"',
    '123',
    'true',
    'null',
    '{"a":1}',
    '日本語',
    '+ plus',
    'under_score ~ tilde',
  ];

  it.each(QUERIES)('search %j', (q) => {
    const internal = `/search${toExternalSearch({ q })}`;
    const ext = externalOf(internal).href;
    expect(ext.startsWith('/#search/text%253D')).toBe(true);
    // Only unreserved characters and %-escapes may appear in the fragment.
    expect(ext.slice(2)).toMatch(/^[A-Za-z0-9\-._~!*'()/%]+$/);
    expect(parseSearchSegment(ext.slice('/#search/'.length))).toEqual({ q });
    expect(internalOf(ext).href).toBe(internal);
  });

  it('a search with every filter', () => {
    const search = {
      q: 'milk',
      type: 'list',
      thing: 'FOOD',
      label: 'Work/Clients',
      // An OpenKeep colour id: the address carries Keep's word for it ("blue").
      color: 'fog',
      collaborator: 'u1',
    };
    expect(parseSearchSegment(searchFragment(search).slice('search/'.length))).toEqual(search);
  });

  it('a search under an open note', () => {
    const internal = `/search?q=milk&type=list&note=${ID}`;
    const open = externalOf(internal, 'LIST');
    expect(open.href).toBe(`/#LIST/${ID}`);
    expect(open.base).toBe('/search?q=milk&type=list');
    expect(internalOf(open.href, open.base).href).toBe(internal);
  });

  it('survives the account index and the query overlays', () => {
    const out = toExternal(`/archive?note=${ID}&viewer=${ID}`, { prefix: '/u/0' });
    expect(out.href).toBe(`/u/0/?viewer=${ID}#NOTE/${ID}`);
    expect(internalOf(out.href, out.base).href).toBe(`/archive?viewer=${ID}&note=${ID}`);
  });
});

/**
 * What keep.google.com wrote on 2026-12-19 (search-encoding-2026-12-19.json,
 * close-reload-filters-2026-12-19.json): the fragment must match byte for byte.
 */
const KEEP_FRAGMENTS: Array<[Record<string, string>, string]> = [
  [{ q: 'queijo fresco' }, '#search/text%253Dqueijo%252Cfresco'],
  [{ q: 'ação' }, '#search/text%253Da%2525C3%2525A7%2525C3%2525A3o'],
  [{ q: '50%' }, '#search/text%253D50%252525'],
  [{ q: 'a&b' }, '#search/text%253Da%252526b'],
  [{ q: 'c#' }, '#search/text%253Dc%252523'],
  [{ q: 'a/b' }, '#search/text%253Da%25252Fb'],
  [{ q: 'a+b' }, '#search/text%253Da%25252Bb'],
  [{ type: 'reminder' }, '#search/reminder'],
  [{ type: 'list' }, '#search/list'],
  [{ type: 'image' }, '#search/image'],
  [{ thing: 'BOOKS' }, '#search/categories%253DBOOKS'],
  [{ thing: 'FOOD' }, '#search/categories%253DFOOD'],
  [{ thing: 'MOVIES' }, '#search/categories%253DMOVIES'],
  [{ thing: 'MUSIC' }, '#search/categories%253DMUSIC'],
  [{ q: 'a b', type: 'reminder' }, '#search/text%253Da%252Cb%2526reminder'],
  // The label, colour, Things and type tiles, alone and then with "a b" typed
  // (measured on keep.google.com, 2026-12-19).
  [{ label: 'okp-teste' }, '#search/tags%253Dokp-teste'],
  [{ q: 'a b', label: 'okp-teste' }, '#search/text%253Da%252Cb%2526tags%253Dokp-teste'],
  [{ color: 'mint' }, '#search/color%253Dgreen'],
  [{ q: 'a b', color: 'mint' }, '#search/text%253Da%252Cb%2526color%253Dgreen'],
  [{ q: 'a b', thing: 'FOOD' }, '#search/text%253Da%252Cb%2526categories%253DFOOD'],
  [{ q: 'a b', type: 'list' }, '#search/text%253Da%252Cb%2526list'],
];

/** Keep's word for every colour, each read back by its search field (2026-12-19). */
const KEEP_COLOR_WORDS: Array<[string, string]> = [
  ['default', 'default'],
  ['coral', 'red'],
  ['peach', 'orange'],
  ['sand', 'yellow'],
  ['mint', 'green'],
  ['sage', 'teal'],
  ['fog', 'blue'],
  ['storm', 'cerulean'],
  ['dusk', 'purple'],
  ['blossom', 'pink'],
  ['clay', 'brown'],
  ['chalk', 'gray'],
];

describe('the search fragment, as Keep writes it', () => {
  it.each(KEEP_FRAGMENTS)('%j → %s', (search, fragment) => {
    expect(`#${searchFragment(search)}`).toBe(fragment);
    expect(externalOf(`/search${toExternalSearch(search)}`).href).toBe(`/${fragment}`);
  });

  it.each(KEEP_FRAGMENTS)('%j ← %s', (search, fragment) => {
    expect(parseSearchSegment(fragment.slice('#search/'.length))).toEqual(search);
    expect(internalOf(`/${fragment}`).href).toBe(`/search${toExternalSearch(search)}`);
  });

  it('joins text, a type and a Things tile in Keep’s order', () => {
    expect(searchFragment({ thing: 'TV', type: 'list', q: 'x' })).toBe(
      `search/${encodeURIComponent(encodeURIComponent('text=x&list&categories=TV'))}`,
    );
  });

  it.each(KEEP_COLOR_WORDS)(
    'writes the colour %s as Keep’s %s, and reads it back',
    (color, word) => {
      const fragment = `search/${encodeURIComponent(encodeURIComponent(`color=${word}`))}`;
      expect(searchFragment({ color })).toBe(fragment);
      expect(parseSearchSegment(fragment.slice('search/'.length))).toEqual({ color });
    },
  );

  it('reads Keep’s "white" as the default colour, and OpenKeep’s own ids and label= too', () => {
    expect(parseSearchSegment('color%253Dwhite')).toEqual({ color: 'default' });
    expect(parseSearchSegment('color%3Dmint')).toEqual({ color: 'mint' });
    expect(parseSearchSegment('label%3Dwork')).toEqual({ label: 'work' });
    expect(parseSearchSegment('color%3Dnope')).toEqual({});
  });

  it('joins text, then the filters, in Keep’s order', () => {
    expect(searchFragment({ color: 'fog', label: 'Work', thing: 'TV', type: 'list', q: 'x' })).toBe(
      `search/${encodeURIComponent(encodeURIComponent('text=x&list&categories=TV&tags=Work&color=blue'))}`,
    );
  });

  it('collapses runs of whitespace the way splitting into terms does', () => {
    expect(searchFragment({ q: '  queijo   fresco ' })).toBe('search/text%253Dqueijo%252Cfresco');
    expect(searchFragment({ q: '   ' })).toBe('search');
  });
});

describe('search segments', () => {
  it('reads what Keep writes, and the single-encoded forms', () => {
    expect(parseSearchSegment('text%253Dqueijo%252Cfresco')).toEqual({ q: 'queijo fresco' });
    expect(parseSearchSegment('text%3Dqueijo')).toEqual({ q: 'queijo' });
    expect(parseSearchSegment('text%3Dqueijo%2Cfresco')).toEqual({ q: 'queijo fresco' });
    expect(parseSearchSegment('categories%3DFOOD')).toEqual({ thing: 'FOOD' });
    expect(parseSearchSegment('reminder%2526categories%253DTRAVEL')).toEqual({
      type: 'reminder',
      thing: 'TRAVEL',
    });
    // OpenKeep's own earlier spelling.
    expect(parseSearchSegment('text%3Dmilk%26type%3Dlist')).toEqual({ q: 'milk', type: 'list' });
    expect(parseSearchSegment('text%3Dqueijo%2520fresco')).toEqual({ q: 'queijo fresco' });
    expect(parseSearchSegment('text%3Dqueijo%20fresco')).toEqual({ q: 'queijo fresco' });
    expect(parseSearchSegment('text%3D100%25')).toEqual({ q: '100%' });
    expect(parseSearchSegment('reminder')).toEqual({ type: 'reminder' });
    expect(parseSearchSegment('%')).toEqual({});
  });
});

describe('helpers', () => {
  it('tell a note address from a view', () => {
    expect(openNoteIdAt(at(`/#NOTE/${ID}`))).toBe(ID);
    expect(openNoteIdAt(at(`/?note=${ID}`))).toBe(ID);
    expect(openNoteIdAt(at('/#archive'))).toBeUndefined();
    expect(hasNote(`/?note=${ID}`)).toBe(true);
    expect(hasNote('/')).toBe(false);
    expect(withoutNote(`/archive?note=${ID}`)).toBe('/archive');
    expect(noteKindInHash(`#LIST/${ID}`)).toBe('LIST');
    expect(noteKindInHash('#home')).toBeUndefined();
  });
});

/** A search string exactly as the router writes it. */
function toExternalSearch(search: Record<string, string>): string {
  return defaultStringifySearch(search);
}
