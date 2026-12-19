// @vitest-environment happy-dom
import type { RouterHistory } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKeepHistory, currentNoteId } from './keep-history.js';

const ID = '0195e5f0-1111-7222-8333-444455556666';
const OTHER = '0195e5f0-1111-7222-8333-777788889999';

const bar = () => `${location.pathname}${location.search}${location.hash}`;
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

let history: ReturnType<typeof createKeepHistory> | undefined;

/** Starts a router history on an address, as a page load would. */
function load(url: string, state: unknown = null) {
  window.history.replaceState(state, '', url);
  history = createKeepHistory({ noteKind: (id) => (id === OTHER ? 'LIST' : undefined) });
  return history;
}

const go = async (h: RouterHistory, path: string, action: 'push' | 'replace' = 'push') => {
  h[action](path, {});
  await tick();
};

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  history?.destroy();
  history = undefined;
});

describe('reading the address', () => {
  it('hands the router path routes', () => {
    expect(load('/#archive').location.href).toBe('/archive');
    expect(load('/#label/Work/Clients').location.pathname).toBe('/label/Work/Clients');
    const search = load('/#search/text%3Dmilk').location;
    expect(search.pathname).toBe('/search');
    expect(search.search).toBe('?q=milk');
  });

  it('opens a note over the view kept in the entry, else over Notes', () => {
    expect(load(`/#NOTE/${ID}`).location.href).toBe(`/?note=${ID}`);
    destroyLast();
    const withBase = load(`/#NOTE/${ID}`, {
      __TSR_key: 'k',
      key: 'k',
      __TSR_index: 1,
      __okBase: '/archive',
    });
    expect(withBase.location.href).toBe(`/archive?note=${ID}`);
    // The router never sees the bookkeeping.
    expect(withBase.location.state).not.toHaveProperty('__okBase');
  });

  it('rewrites an old address in place, without a new entry', () => {
    const before = window.history.length;
    load(`/archive?note=${ID}`);
    expect(bar()).toBe(`/#NOTE/${ID}`);
    expect(window.history.length).toBe(before);
    expect(history?.location.href).toBe(`/archive?note=${ID}`);
    expect(currentNoteId()).toBe(ID);
    destroyLast();

    load('/label/Work/Clients');
    expect(bar()).toBe('/#label/Work/Clients');
    destroyLast();
    load('/search?q=milk');
    expect(bar()).toBe('/#search/text%253Dmilk');
  });

  it('leaves the first-load address, an unknown fragment and other pages as they are', () => {
    load('/');
    expect(bar()).toBe('/');
    destroyLast();
    load('/#nonsense');
    expect(bar()).toBe('/#nonsense');
    expect(history?.location.href).toBe('/#nonsense');
    destroyLast();
    load('/login?redirect=%2F');
    expect(bar()).toBe('/login?redirect=%2F');
    expect(history?.location.pathname).toBe('/login');
  });

  it('keeps the account prefix', async () => {
    const h = load('/u/0/#home');
    expect(h.location.href).toBe('/');
    await go(h, '/archive');
    expect(bar()).toBe('/u/0/#archive');
    expect(h.createHref('/trash')).toBe('/u/0/#trash');
  });
});

describe('writing the address', () => {
  it('writes Keep’s form for every push and replace', async () => {
    const h = load('/');
    await go(h, '/reminders');
    expect(bar()).toBe('/#reminders');
    await go(h, '/search?q=queijo', 'replace');
    expect(bar()).toBe('/#search/text%253Dqueijo');
    await go(h, '/label/Work/Clients');
    expect(bar()).toBe('/#label/Work/Clients');
    expect(h.location.href).toBe('/label/Work/Clients');
  });

  it('writes LIST for a list note and keeps the view underneath in the entry', async () => {
    const h = load('/#archive');
    await go(h, `/archive?note=${OTHER}`);
    expect(bar()).toBe(`/#LIST/${OTHER}`);
    expect(window.history.state.__okBase).toBe('/archive');
    expect(h.location.href).toBe(`/archive?note=${OTHER}`);
  });

  it('turns the bare first-load address into #home before leaving it', async () => {
    const h = load('/');
    await go(h, `/?note=${ID}`);
    expect(bar()).toBe(`/#NOTE/${ID}`);
    window.history.back();
    await tick(30);
    expect(bar()).toBe('/#home');
  });

  it('rewrites NOTE to LIST once the note turns out to be a list', async () => {
    const h = load(`/#NOTE/${OTHER}`);
    expect(bar()).toBe(`/#NOTE/${OTHER}`);
    h.syncNoteKind();
    expect(bar()).toBe(`/#LIST/${OTHER}`);
  });
});

describe('closing a note', () => {
  // Keep, measured 2026-12-19 (close-reload-filters-2026-12-19.json): closing
  // pushes the view underneath; it is not the Back button.
  it('pushes the view the note was opened from; Back reopens the note, Forward is empty', async () => {
    const h = load('/#home');
    const before = window.history.length;
    await go(h, `/?note=${ID}`);
    expect(bar()).toBe(`/#NOTE/${ID}`);
    expect(window.history.length).toBe(before + 1);

    await go(h, '/');
    expect(bar()).toBe('/#home');
    expect(h.location.href).toBe('/');
    expect(window.history.length).toBe(before + 2);

    window.history.forward();
    await tick(30);
    expect(bar()).toBe('/#home');

    window.history.back();
    await tick(30);
    expect(bar()).toBe(`/#NOTE/${ID}`);
    expect(h.location.href).toBe(`/?note=${ID}`);
  });

  it('after a reload, closing returns to the view the note was opened from', async () => {
    const h = load(`/#NOTE/${ID}`, {
      __TSR_key: 'k',
      key: 'k',
      __TSR_index: 1,
      __okBase: '/archive',
    });
    expect(h.location.href).toBe(`/archive?note=${ID}`);
    await go(h, '/archive');
    expect(bar()).toBe('/#archive');
  });

  it('pushes Notes when the note was typed into the bar', async () => {
    const h = load(`/#NOTE/${ID}`);
    await go(h, '/');
    expect(bar()).toBe('/#home');
    expect(h.location.href).toBe('/');
  });

  it('a hop from one note to another is an ordinary entry', async () => {
    const h = load('/#home');
    await go(h, `/?note=${ID}`);
    await go(h, `/?note=${OTHER}`);
    expect(bar()).toBe(`/#LIST/${OTHER}`);
    window.history.back();
    await tick(30);
    expect(bar()).toBe(`/#NOTE/${ID}`);
  });
});

function destroyLast() {
  history?.destroy();
  history = undefined;
}
