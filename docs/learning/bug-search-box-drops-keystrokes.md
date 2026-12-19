---
name: A search box fed straight from the address drops fast keystrokes
description: The header search inputs were controlled by the router's `q`; behind the Keep history layer each keystroke saw an empty box and only the last letter survived
type: project
category: bug
date: 2026-12-19
---
The header search fields (wide, narrow and phone) rendered `value={q from the URL}` and navigated on every change. Once the Keep history layer (`lib/keep-history.ts`) sat between the router and the browser, the router's state caught up a beat after each keystroke, and Playwright's `keyboard.type('Narrow')` left `#search/text%253Dw`: every key was typed into a box that still read empty.

**Fix:** `useSearchDraft` in `components/shell/TopBar.tsx` shows what was typed; an address that is one of those keystrokes arriving late is ignored, any other change (Clear, Back, a link) replaces the text.
**How to apply:** never feed a text input straight from router search params when every keystroke navigates; keep a local draft. `fill()` hides this class of bug (one input event), so type character by character in e2e where it matters.
**Evidence:** `e2e/tests/narrow.spec.ts` "the search icon leads to the search page…" failed the same way with the package's original history layer and passes with the draft (2026-12-19).
