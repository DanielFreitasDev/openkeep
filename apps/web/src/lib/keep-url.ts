import {
  NOTE_COLORS,
  type NoteColor,
  SEARCH_TYPES,
  type SearchType,
  THING_CATEGORIES,
  type ThingCategory,
} from '@openkeep/shared';
import { defaultParseSearch, defaultStringifySearch } from '@tanstack/react-router';

/**
 * The address bar, Keep style, and the router's own routes, translated both
 * ways (EDIT-07). The router keeps working on path routes (`/archive`,
 * `/label/$`, `/search?q=`, the editor as `?note=<uuid>`); the browser shows
 * what keep.google.com shows:
 *
 *   /#home  /#reminders  /#archive  /#trash  /#templates
 *   /#label/<name>        /#search  /#search/text%253Dmilk  /#search/list
 *   /#search/categories%253DFOOD  /#search/tags%253Dwork  /#search/color%253Dgreen
 *   /#NOTE/<id>           /#LIST/<id>     (an open text note / list note)
 *
 * Everything here is pure: `keep-history.ts` wires it to the browser. "Internal"
 * means the router's href, "external" the one in the address bar.
 */

export type NoteKind = 'NOTE' | 'LIST';

/** Views without parameters, by internal path. */
const FIXED_VIEWS: Record<string, string> = {
  '/': 'home',
  '/reminders': 'reminders',
  '/archive': 'archive',
  '/trash': 'trash',
  '/templates': 'templates',
};
const FRAGMENT_VIEWS: Record<string, string> = Object.fromEntries(
  Object.entries(FIXED_VIEWS).map(([path, name]) => [name, path]),
);

/** The search screen's own parameters; they travel in the fragment. */
const SEARCH_KEYS = ['q', 'type', 'thing', 'label', 'color', 'collaborator'] as const;

/**
 * The word Keep writes for each note colour in a search address: its Colours
 * tiles give `color=green` for Mint, and its search field reads every one of
 * these back ("white" too, as the default), measured on keep.google.com on
 * 2026-12-19.
 */
const KEEP_COLOR_WORDS: Record<NoteColor, string> = {
  default: 'default',
  coral: 'red',
  peach: 'orange',
  sand: 'yellow',
  mint: 'green',
  sage: 'teal',
  fog: 'blue',
  storm: 'cerulean',
  dusk: 'purple',
  blossom: 'pink',
  clay: 'brown',
  chalk: 'gray',
};
const COLOR_BY_KEEP_WORD: Record<string, NoteColor> = {
  ...Object.fromEntries(Object.entries(KEEP_COLOR_WORDS).map(([color, word]) => [word, color])),
  white: 'default',
};
const isNoteColor = (value: string): value is NoteColor =>
  (NOTE_COLORS as readonly string[]).includes(value);

/** `/u/0/` is the account index Keep puts in front of everything. */
const ACCOUNT_PREFIX = /^\/u\/\d+(?=\/|$)/;

type SearchObject = Record<string, unknown>;
interface Parsed {
  pathname: string;
  search: SearchObject;
  hash: string;
}

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/** What the router does to a path: whitespace and non-ASCII get percent-encoded. */
const encodePath = (path: string): string =>
  // biome-ignore lint/suspicious/noControlCharactersInRegex: an ASCII range check
  path.replace(/\s|[^\u0000-\u007F]/gu, encodeURIComponent);

const trimPath = (path: string): string =>
  path.length > 1 && path.endsWith('/') ? path.replace(/\/+$/, '') || '/' : path;

function parseHref(href: string): Parsed {
  const hashAt = href.indexOf('#');
  const hash = hashAt >= 0 ? href.slice(hashAt + 1) : '';
  const rest = hashAt >= 0 ? href.slice(0, hashAt) : href;
  const queryAt = rest.indexOf('?');
  return {
    pathname: trimPath(queryAt >= 0 ? rest.slice(0, queryAt) : rest) || '/',
    search: queryAt >= 0 ? defaultParseSearch(rest.slice(queryAt)) : {},
    hash,
  };
}

function formatSearch(search: SearchObject): string {
  const clean = Object.fromEntries(Object.entries(search).filter(([, v]) => v !== undefined));
  return defaultStringifySearch(clean);
}

function formatHref({ pathname, search, hash }: Parsed): string {
  return `${pathname}${formatSearch(search)}${hash ? `#${hash}` : ''}`;
}

const noteIdOf = (search: SearchObject): string | undefined => {
  const note = search.note;
  return typeof note === 'string' && note !== '' ? note : undefined;
};

const isLabelPath = (pathname: string) => pathname.startsWith('/label/') && pathname.length > 7;
/** A path that used to be an OpenKeep address: the compatibility layer rewrites it. */
const isViewPath = (pathname: string) =>
  pathname in FIXED_VIEWS || isLabelPath(pathname) || pathname === '/search';

// ── the search fragment ──────────────────────────────────────────────────

const isSearchType = (value: string): value is SearchType =>
  (SEARCH_TYPES as readonly string[]).includes(value);
const isThing = (value: string): value is ThingCategory =>
  (THING_CATEGORIES as readonly string[]).includes(value);

/**
 * The search fragment, byte for byte as Keep writes it (measured 2026-12-19:
 * search-encoding and the filter tiles): a parameter list joined by `&` —
 * the free text as `text=` with its terms (split on whitespace, each
 * percent-encoded) joined by `,`, then the filter: a content type as a bare
 * word (`reminder`, `list`, `image`, …), a Things tile as `categories=FOOD`,
 * a label as `tags=<name>`, a colour as `color=<Keep's word>` — and the whole
 * list percent-encoded twice. "queijo fresco" is
 * `#search/text%253Dqueijo%252Cfresco`; the Lists tile alone is `#search/list`;
 * Reminders then "a b" is `#search/text%253Da%252Cb%2526reminder`; the label
 * "work" then "a b" is `#search/text%253Da%252Cb%2526tags%253Dwork`. Nothing at
 * all is `#search`. The collaborator filter is OpenKeep's own (Keep's People
 * tiles were not read) and follows as `collaborator=<id>`.
 */
export function searchFragment(search: SearchObject): string {
  const text = (key: string) => {
    const value = search[key];
    return value === undefined || value === null ? '' : String(value);
  };
  const params: string[] = [];
  const terms = text('q')
    .split(/\s+/)
    .filter((term) => term !== '');
  if (terms.length > 0) params.push(`text=${terms.map(encodeURIComponent).join(',')}`);
  if (isSearchType(text('type'))) params.push(text('type'));
  if (isThing(text('thing'))) params.push(`categories=${text('thing')}`);
  if (text('label') !== '') params.push(`tags=${encodeURIComponent(text('label'))}`);
  const color = text('color');
  if (color !== '') {
    params.push(
      `color=${encodeURIComponent(isNoteColor(color) ? KEEP_COLOR_WORDS[color] : color)}`,
    );
  }
  if (text('collaborator') !== '') {
    params.push(`collaborator=${encodeURIComponent(text('collaborator'))}`);
  }
  if (params.length === 0) return 'search';
  return `search/${encodeURIComponent(encodeURIComponent(params.join('&')))}`;
}

/**
 * The inverse. Reads Keep's double-encoded list, the single-encoded form a
 * person may type (`#search/text%3Dmilk`, which Keep accepts too), Keep's
 * colour words and OpenKeep's own colour ids, and the `text=…&type=list` and
 * `label=` forms OpenKeep wrote before; what it does not know it ignores.
 */
export function parseSearchSegment(segment: string): SearchObject {
  let list = safeDecode(segment);
  // Double-encoded: one decode still leaves `%3D`/`%26` where `=`/`&` belong.
  if (!/[=&]/.test(list) && /%[0-9a-f]{2}/i.test(list)) list = safeDecode(list);
  const out: SearchObject = {};
  for (const param of list.split('&')) {
    const eq = param.indexOf('=');
    const name = eq < 0 ? param : param.slice(0, eq);
    const raw = eq < 0 ? '' : param.slice(eq + 1);
    if (eq < 0) {
      if (isSearchType(name) && out.type === undefined) out.type = name;
      continue;
    }
    const value = safeDecode(raw);
    if (name === 'text') {
      const q = raw
        .split(',')
        .map(safeDecode)
        .filter((term) => term !== '')
        .join(' ');
      if (q !== '') out.q = q;
    } else if (name === 'categories') {
      const thing = value.split(',')[0] ?? '';
      if (isThing(thing) && out.thing === undefined) out.thing = thing;
    } else if (name === 'type') {
      if (isSearchType(value) && out.type === undefined) out.type = value;
    } else if (name === 'tags' || name === 'label') {
      if (value !== '' && out.label === undefined) out.label = value;
    } else if (name === 'color') {
      const color =
        COLOR_BY_KEEP_WORD[value.toLowerCase()] ?? (isNoteColor(value) ? value : undefined);
      if (color && out.color === undefined) out.color = color;
    } else if (name === 'collaborator') {
      if (value !== '') out.collaborator = value;
    }
  }
  return out;
}

// ── internal → external ──────────────────────────────────────────────────

export interface ExternalHref {
  /** What the address bar shows; the internal href itself for non-shell routes. */
  href: string;
  /**
   * With a note open: the view underneath (internal href, no `note`), which the
   * bar cannot say. The history layer keeps it in the entry's state.
   */
  base?: string;
}

export function toExternal(
  internalHref: string,
  opts: { prefix?: string; noteKind?: (id: string) => NoteKind | undefined } = {},
): ExternalHref {
  const parsed = parseHref(internalHref);
  const { pathname } = parsed;
  if (!isViewPath(pathname)) return { href: internalHref };

  const { note: _note, ...rest } = parsed.search;
  const note = noteIdOf(parsed.search);
  const onSearch = pathname === '/search';
  const ownKeys: readonly string[] = onSearch ? SEARCH_KEYS : [];
  const viewSearch = Object.fromEntries(Object.entries(rest).filter(([k]) => ownKeys.includes(k)));
  // Everything else (the drawing screen, the picture viewer, …) is not a view:
  // it stays in the real query string, as it always did.
  const overlay = Object.fromEntries(Object.entries(rest).filter(([k]) => !ownKeys.includes(k)));

  let fragment: string;
  let base: string | undefined;
  if (note) {
    fragment = `${opts.noteKind?.(note) ?? 'NOTE'}/${encodeURIComponent(note)}`;
    base = formatHref({ pathname, search: viewSearch, hash: '' });
  } else if (onSearch) {
    fragment = searchFragment(viewSearch);
  } else if (isLabelPath(pathname)) {
    fragment = `label/${pathname.slice(7)}`;
  } else if (pathname === '/' && parsed.hash) {
    // An unknown fragment the router was left on: the address stays as typed.
    fragment = parsed.hash;
  } else {
    fragment = FIXED_VIEWS[pathname] ?? 'home';
  }
  const href = `${opts.prefix ?? ''}/${formatSearch(overlay)}#${fragment}`;
  return base === undefined ? { href } : { href, base };
}

// ── external → internal ──────────────────────────────────────────────────

interface FragmentView {
  pathname: string;
  search: SearchObject;
  hash: string;
  note?: string;
}

function parseFragment(fragment: string): FragmentView {
  const home: FragmentView = { pathname: '/', search: {}, hash: '' };
  if (fragment === '') return home;
  const slash = fragment.indexOf('/');
  const head = (slash < 0 ? fragment : fragment.slice(0, slash)).toLowerCase();
  const tail = slash < 0 ? '' : fragment.slice(slash + 1);

  if (tail === '' && head in FRAGMENT_VIEWS)
    return { ...home, pathname: FRAGMENT_VIEWS[head] ?? '/' };
  if (head === 'label' && tail !== '') return { ...home, pathname: `/label/${encodePath(tail)}` };
  if (head === 'search') {
    return { ...home, pathname: '/search', search: tail === '' ? {} : parseSearchSegment(tail) };
  }
  if ((head === 'note' || head === 'list') && tail !== '' && !tail.includes('/')) {
    return { ...home, note: safeDecode(tail) };
  }
  // Unknown: Notes underneath, the fragment kept so the bar stays as typed.
  return { ...home, hash: fragment };
}

export interface InternalHref {
  href: string;
  /** An old OpenKeep address (`/archive`, `/?note=…`): rewrite the bar, no new entry. */
  legacy: boolean;
  /** The note the address opens, when it does. */
  note?: string;
}

/**
 * `base` is the view underneath an open note, as `toExternal` handed it out;
 * without one (a typed address, a link) the note opens over Notes.
 */
export function toInternal(
  ext: { pathname: string; search: string; hash: string },
  base?: string,
): InternalHref {
  const prefix = ACCOUNT_PREFIX.exec(ext.pathname)?.[0] ?? '';
  const pathname = trimPath(ext.pathname.slice(prefix.length) || '/');
  const asTyped = `${ext.pathname}${ext.search}${ext.hash}`;
  const real: SearchObject = ext.search ? defaultParseSearch(ext.search) : {};

  if (pathname !== '/') {
    // Any other path is a page of its own (/login, /s/…), except the views
    // OpenKeep used to put in the path.
    if (!isViewPath(pathname)) return { href: asTyped, legacy: false };
    const href = formatHref({ pathname, search: real, hash: '' });
    return { href, legacy: true, note: noteIdOf(real) };
  }

  const view = parseFragment(ext.hash.slice(1));
  let { pathname: viewPath, search: viewSearch } = view;
  if (view.note !== undefined && base !== undefined) {
    const under = parseHref(base);
    if (isViewPath(under.pathname)) {
      viewPath = under.pathname;
      viewSearch = under.search;
    }
  }
  const { note: realNote, ...overlay } = real;
  const note = view.note ?? noteIdOf({ note: realNote });
  const search: SearchObject = { ...viewSearch, ...overlay };
  if (note !== undefined) search.note = note;
  const href = formatHref({ pathname: viewPath, search, hash: view.hash });
  // `/?note=…` is the old way to open a note; the new way is a fragment.
  return { href, legacy: view.note === undefined && note !== undefined, note };
}

/** The note an address opens, if any (what `window.location` says right now). */
export function openNoteIdAt(
  location: { pathname: string; search: string; hash: string },
  base?: string,
): string | undefined {
  return toInternal(location, base).note;
}

/** The part of an internal href that names the view and its overlays, without any note. */
export function withoutNote(internalHref: string): string {
  const parsed = parseHref(internalHref);
  const { note: _note, ...search } = parsed.search;
  return formatHref({ ...parsed, search });
}

/** Whether an internal href has an open note. */
export function hasNote(internalHref: string): boolean {
  return noteIdOf(parseHref(internalHref).search) !== undefined;
}

/** The kind written in an external hash (`NOTE` or `LIST`), if it is a note address. */
export function noteKindInHash(hash: string): NoteKind | undefined {
  const head = hash.slice(1).split('/', 1)[0]?.toUpperCase();
  return head === 'NOTE' || head === 'LIST' ? head : undefined;
}
