---
name: The address bar is Keep's; the router keeps its path routes
description: A history layer translates between the router's path routes and Keep's fragment addresses (#home, #NOTE/<id>); the view under an open note rides in history.state
type: project
category: decision
updated: 2026-12-19
date: 2026-12-19
---
`lib/keep-history.ts` wraps TanStack Router's browser history and `lib/keep-url.ts` holds the pure mapping. The router, `<Link>` and every `navigate({ to, search })` still use `/archive`, `/label/$` and `?note=<uuid>`; the bar shows `/#archive`, `/#label/<name>`, `/#search/text%253D<q>` and `/#NOTE/<id>` (`#LIST/<id>` for a list).

**Problem/Context:** EDIT-07 asked for Keep's address format. A hash history would have moved `/login`, `/s/<token>` and `/oauth/consent` into the fragment, and rewriting every `navigate` call would have collided with the other work packages.
**Why it matters:** the URL is the only state Back, Forward, reload and a typed link share, and a fragment cannot name the view an open note covers.
**How to apply:**
- Never read `window.location.search` for the open note: use `currentNoteId()` (or the router's search). The note id is no longer in the query string.
- The view under an open note is `history.state.__okBase`. Closing pushes that view's address, as Keep does (measured 2026-12-19); it is not `history.back()`, so Back after closing reopens the note. (The package first closed with Back via an `__okBack` marker; dropped for Keep's behavior.)
- The search fragment is Keep's byte for byte: `text=` terms joined by `,`, type words, `categories=<CAT>`, `tags=<label>`, `color=<Keep's word>` (`green` for Mint, `cerulean` for Storm), joined by `&` with the text first, the list `encodeURIComponent`'d twice. Assert exact strings in tests (`#search/text%253Dqueijo%252Cfresco`, `#search/text%253Da%252Cb%2526tags%253Dwork`).
- A return address given to a server (OAuth `callbackURL`) must be `currentAppHref()`, the router's href: the fragment, and so the open note, does not survive the round trip.
- Overlays (`drawing`, `photo`, `viewer`, `new`, `compose`, `record`) are not views: they stay in the real query string, in the router's own search encoding.
- Internal hrefs must use the router's encoding (`defaultStringifySearch`, percent-encoded non-ASCII in paths), or `isSameLocation` stops matching and a click on the current view pushes a duplicate entry.
- `createBrowserHistory` replaces `history.state` with a bare key on first use when none exists, so rewrite a legacy address (`replaceState`) only after creating it.
- Old links (`/?note=`, `/archive`, `/label/…`, `/search?q=`) are rewritten in place; the calendar feed, the browser extension, push notifications and note bodies (`<a href="?note=…">`, DECISIONS #29) still produce them.
**Evidence:** `keep-url.test.ts` (mapping both ways, encoding edge cases) and `e2e/tests/routes.spec.ts`; DECISIONS #64.
