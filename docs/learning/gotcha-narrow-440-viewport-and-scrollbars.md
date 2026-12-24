---
name: Keep's narrow window cuts its notes and does not scroll; scrollTo hides that
description: How to tell a page that scrolls sideways from one that is only wider than its window, and how to compare Keep's narrow layout in tests
type: project
category: gotcha
date: 2026-12-19
updated: 2026-12-24
---
In a window under 440px Keep's cards and composer keep 344px and are cut at the edge. The page has `body { min-width: 360px; overflow-x: hidden }`: the wheel, the arrows and a finger do not move it, only the focus and scripts do.

**Problem/Context:** the first reading took `scrollWidth − clientWidth` (62px at 390) and a `scrollTo` that worked for a page that scrolls sideways, and OpenKeep was built to scroll (DECISIONS #69, corrected by #87). `scrollTo` also works on a page with `overflow-x: hidden`.
**How to apply:**
- Ask with a real gesture (`mouse.wheel`, an arrow key, CDP `Input.synthesizeScrollGesture`), never with `scrollTo` or `scrollWidth` alone.
- `overflow-x: hidden` goes on `body`, which hands it to the window: on `html` it would fight the editor's scroll lock, and `clip` would keep the browser from bringing a focused control into view.
- Playwright's `click()` scrolls a cut-off control into view and leaves the page moved, on Keep too. Press by coordinates in a probe.
- It scrolls again each time it retries, sideways too: a card pressed while the board was still taking its places ended under the rail at 390px, and every later try found the rail. Open the note by its address, or wait until the card holds still (`openNoteCard`).
- OpenKeep's own scrollbar takes its 12px in headless Chromium as well: a tall page in a 390px window has a `clientWidth` of 378, and dialogs across the window measure 378.
- On a phone both apps are laid out 441px wide with a `clientWidth` of 390 at scale 1. Set the emulation before the page loads: after a reload in the same tab Keep read a scale of 0.89, which was the tab's past and not its meta. `maximum-scale` is not copied (WCAG 1.4.4).
**Evidence:** probes on keep.google.com from 390 to 700px and on an emulated phone, 2026-12-23; `narrow.spec.ts`; MATRIX NARROW-08.
