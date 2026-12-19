---
name: Keep the editor's dialog `trap-focus`, or Base UI restores the page lock
description: Without `modal="trap-focus"` Base UI's dialog locks scroll a tick after the editor's own lock, saves `overflow: hidden` as the page's, and writes it back on close — the board can no longer scroll
type: project
category: bug
date: 2026-12-18
---
The note editor locks the page itself, with `body` `overflow: hidden` plus a scrollbar-wide margin, so its `Dialog.Root` must stay `modal="trap-focus"`.

**Problem/Context:** the prop went missing while another bug was being chased, and its comment stayed behind. With Base UI's default `modal={true}`, `useDialogRoot` calls `useScrollLock`. In `@base-ui/utils` 0.3.1 that lock runs a tick later (`Timeout.start(0, …)`), so it saved the editor's `overflow: hidden` as the page's own and wrote it back on release, after the editor's cleanup. The body stayed hidden: the board could not scroll after the first note was closed. Every later open found no scrollbar to pay back, so the board moved 6px.
**Why it matters:** it ships silently. Playwright's headless Chromium hides scrollbars, so geometry checks pass. Clearing the styles a frame later does not help either, because Base UI's restore lands after it. Moving the lock to `<html>` keeps Base UI out (it bails on an author-hidden root), but here it turns `<body>` (`overflow-y: auto`) into the scroller and resets `window.scrollY` to 0.
**How to apply:** keep `modal="trap-focus"` on the editor's `Dialog.Root` and the lock in a `useLayoutEffect` that restores exactly what it set. Measure the gutter with `scrollbarGutter()` (`apps/web/src/lib/scrollbar.ts`). Test outcomes rather than geometry: "closing a note gives the page its scroll back" and "opening and closing a note keeps the grid scrolled where it was" in `notes-core.spec.ts`.
**Evidence:** traced on 2026-12-18 with a `MutationObserver` on `body[style]`: the editor's removal at 1124 ms was followed by `overflow: hidden;` at 1125 ms. The scroll-back test fails on the code released as v1.46.0 and v1.47.0, and passes with the fix.
