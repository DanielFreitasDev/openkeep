---
name: happy-dom: what the web component tests must stub
description: No execCommand, caches or createImageBitmap; Image never loads; any focus matches :focus-visible; an Icon adds a newline to textContent
type: project
category: gotcha
date: 2026-12-23
---
A component test that hangs or passes for no reason has usually met one of these (happy-dom 21, `// @vitest-environment happy-dom`):

- `document.execCommand`, `caches` and `createImageBitmap` do not exist, and a canvas has no 2D context. Stub them.
- `new Image()` with a blob address fires neither `load` nor `error`: stub `Image`, or pass the size in.
- `matches(':focus-visible')` is true for any focus: stub `Element.prototype.matches` to test the mouse case.
- The svg of an `Icon` puts a newline into `textContent`: trim it. Times hold Keep's U+202F before AM/PM ([look-alike characters](gotcha-literal-text-parity.md)).
- `useIsOnline()` changes 3.2 s after the drop, as Keep does; mock `hooks/use-online.js` to go offline in a component test.
- `qc.fetchQuery(notesQuery)` right after a `setQueryData` does not fetch (30 s of stale time): pass `staleTime: 0`.
- There are no jest-dom matchers and no user-event here: use `fireEvent`, `toBeTruthy()` and `toBeNull()`.
**Evidence:** `NoteImages.test.tsx`, `Tooltip.test.tsx`, `ShareDialog.test.tsx`, `lib/pictures.test.ts` (2026-12-22 and 23).
