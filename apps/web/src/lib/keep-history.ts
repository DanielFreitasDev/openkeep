import type { HistoryLocation, RouterHistory } from '@tanstack/react-router';
import { createBrowserHistory } from '@tanstack/react-router';
import {
  hasNote,
  type NoteKind,
  noteKindInHash,
  openNoteIdAt,
  toExternal,
  toInternal,
} from './keep-url.js';

/**
 * Keep's address bar for a router that thinks in path routes (EDIT-07).
 *
 * The router, and every component that navigates, keep talking `/archive`,
 * `/label/Work`, `/search?q=milk` and `?note=<uuid>`. This history sits between
 * them and the browser and translates both ways (the mapping itself is in
 * `keep-url.ts`), so the bar reads `/#archive`, `#label/Work`,
 * `#search/text%253Dmilk` and `#NOTE/<id>`.
 *
 * An open note's fragment cannot say which view it covers, so the entry's
 * state carries it (`__okBase`): Back, Forward and a reload put the same board
 * under the editor, and a typed `#NOTE/<id>` — no state — opens over Notes.
 *
 * Closing a note is an ordinary push of the view underneath, as on Keep
 * (measured 2026-12-19): `#home` → `#LIST/<id>` → `#home` is three entries,
 * Back after closing reopens the note and Forward has nowhere to go.
 */

/** The view under an open note (an internal href without the note). */
const BASE_KEY = '__okBase';

type RawState = Record<string, unknown>;
type Listener = Parameters<RouterHistory['subscribe']>[0];

export interface KeepHistoryOptions {
  window?: Window;
  /** Whether a note is a list, to write `#LIST/<id>` for it. Unknown notes read as text. */
  noteKind?: (id: string) => NoteKind | undefined;
}

export interface KeepHistory extends RouterHistory {
  /**
   * Re-write the open note's `NOTE`/`LIST` to match what the note is now
   * (a note loaded after the address, or turned into a list).
   */
  syncNoteKind: () => void;
}

/**
 * The router's own href for what the address bar shows right now
 * (`/archive?note=<id>` for `/#NOTE/<id>` opened over Archive). For a return
 * address handed to a server, which keeps the query and may drop the
 * fragment: the history layer rewrites it back into Keep's form on arrival.
 */
export function currentAppHref(win: Window = window): string {
  const base = (win.history.state as RawState | null)?.[BASE_KEY];
  return toInternal(win.location, typeof base === 'string' ? base : undefined).href;
}

/** The note the address bar is opening right now, if any. */
export function currentNoteId(win: Window = window): string | undefined {
  const base = (win.history.state as RawState | null)?.[BASE_KEY];
  return openNoteIdAt(win.location, typeof base === 'string' ? base : undefined);
}

/** `href` as the router's `HistoryLocation`. */
function locationOf(href: string, state: HistoryLocation['state']): HistoryLocation {
  const hashAt = href.indexOf('#');
  const queryAt = href.indexOf('?');
  const pathEnd = [hashAt, queryAt].filter((i) => i >= 0);
  return {
    href,
    pathname: href.slice(0, pathEnd.length > 0 ? Math.min(...pathEnd) : href.length),
    search: queryAt >= 0 ? href.slice(queryAt, hashAt >= 0 ? hashAt : undefined) : '',
    hash: hashAt >= 0 ? href.slice(hashAt) : '',
    state,
  };
}

function userState(state: HistoryLocation['state']): HistoryLocation['state'] {
  const { [BASE_KEY]: _base, ...rest } = state as unknown as RawState;
  return rest as unknown as HistoryLocation['state'];
}

export function createKeepHistory(options: KeepHistoryOptions = {}): KeepHistory {
  const win = options.window ?? window;
  const noteKind = options.noteKind;
  const inner = createBrowserHistory({ window: win });

  const prefix = () => /^\/u\/\d+(?=\/|$)/.exec(win.location.pathname)?.[0] ?? '';
  const external = (internalHref: string) =>
    toExternal(internalHref, { prefix: prefix(), noteKind });

  const baseOf = (ext: HistoryLocation) => {
    const base = (ext.state as unknown as RawState)[BASE_KEY];
    return typeof base === 'string' ? base : undefined;
  };

  let lastExternal: HistoryLocation | undefined;
  let lastInternal: HistoryLocation | undefined;
  /** The router's view of a browser location. Stable while the browser's is. */
  const internal = (ext: HistoryLocation): HistoryLocation => {
    if (ext === lastExternal && lastInternal) return lastInternal;
    const { href } = toInternal(ext, baseOf(ext));
    lastExternal = ext;
    lastInternal = locationOf(href, userState(ext.state));
    return lastInternal;
  };

  // An old OpenKeep address (`/archive`, `/?note=…`) becomes the new one in
  // place: same entry, nothing added to Back.
  const arrived = toInternal(inner.location, baseOf(inner.location));
  if (arrived.legacy) {
    const ext = external(arrived.href);
    win.history.replaceState(
      { ...win.history.state, ...(ext.base === undefined ? {} : { [BASE_KEY]: ext.base }) },
      '',
      ext.href,
    );
  }

  const write = (
    action: 'push' | 'replace',
    internalHref: string,
    state: unknown,
    nav?: { ignoreBlocker?: boolean },
  ) => {
    const here = internal(inner.location);
    const target = external(internalHref);

    // Keep shows `/` on first load and `#home` from the first thing you do:
    // a note opened from the bare address leaves `#home` behind, so Back
    // lands there.
    if (action === 'push' && target.base !== undefined && !hasNote(here.href)) {
      const shown = external(here.href).href;
      if (`${win.location.pathname}${win.location.search}${win.location.hash}` !== shown) {
        inner.flush();
        win.history.replaceState(win.history.state, '', shown);
      }
    }

    const extra: Record<string, unknown> = {};
    if (target.base !== undefined) extra[BASE_KEY] = target.base;
    inner[action](target.href, { ...(state as object), ...extra }, nav);
  };

  const syncNoteKind = () => {
    const kind = noteKindInHash(win.location.hash);
    if (!kind) return;
    inner.flush();
    const here = internal(inner.location);
    const wanted = external(here.href);
    const wantedKind = noteKindInHash(wanted.href.slice(wanted.href.indexOf('#')));
    if (wantedKind && wantedKind !== kind)
      win.history.replaceState(win.history.state, '', wanted.href);
  };

  return {
    get location() {
      return internal(inner.location);
    },
    get length() {
      return inner.length;
    },
    subscribers: inner.subscribers,
    subscribe: (cb: Listener) =>
      inner.subscribe((args) => cb({ ...args, location: internal(args.location) })),
    push: (path, state, nav) => write('push', path, state, nav),
    replace: (path, state, nav) => write('replace', path, state, nav),
    go: (index, nav) => inner.go(index, nav),
    back: (nav) => inner.back(nav),
    forward: (nav) => inner.forward(nav),
    canGoBack: () => inner.canGoBack(),
    createHref: (href) => external(href).href,
    block: (blocker) => inner.block(blocker),
    flush: () => inner.flush(),
    destroy: () => inner.destroy(),
    notify: (action) => inner.notify(action),
    _getBlockers: () => inner._getBlockers(),
    _ignoreNextBeforeUnload: (href) => inner._ignoreNextBeforeUnload?.(href),
    syncNoteKind,
  };
}
